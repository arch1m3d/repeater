package main

// The link to the game: connect, stream, keep the newest frame, reconnect.
// The one rule from RSI's terms that shapes this file: an action is sent only
// because a person pressed something. Nothing here sends one by itself.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"math/rand"
	"net/http"
	"sort"
	"strings"
	"sync"
	"time"
)

const (
	staleAfter   = 5 * time.Second        // same limit StarDeck uses
	silentAfter  = 60 * time.Second       // give up on a stream that says nothing
	sameActionMs = 200 * time.Millisecond // the game's own limit for repeats
	maxHoldMs    = 10000
	actionsEvery = 15 * time.Second
	logSize      = 200
)

// Link states, as the UI knows them.
const (
	stConnecting = "connecting"
	stOffline    = "offline"    // nothing answers on the port
	stPassphrase = "passphrase" // the game refused ours, or we have none
	stWaiting    = "waiting"    // connected, no frame yet
	stLive       = "live"
	stStale      = "stale" // connected, but frames stopped advancing
)

type linkStatus struct {
	State     string   `json:"state"`
	Message   string   `json:"message"`
	Demo      bool     `json:"demo"`
	Addr      string   `json:"addr"`
	Source    string   `json:"source"` // where the passphrase came from
	Hz        float64  `json:"hz"`
	Unknown   []string `json:"unknown,omitempty"` // fields the schema does not know
	ActionsOK bool     `json:"actionsOk"`
	ActionMsg string   `json:"actionsMessage,omitempty"`
	ActionRev int      `json:"actionsRev"`
}

type gameAction struct {
	Name     string `json:"name"`
	Category string `json:"category"`
	Holdable bool   `json:"holdable"`
}

type logEntry struct {
	ID   int    `json:"id"`
	Time int64  `json:"time"`
	Type string `json:"type"`
}

type gameLink struct {
	sch  *schema
	cfg  *configStore
	demo *fakeGame

	mu        sync.Mutex
	status    linkStatus
	frame     []byte // newest frame as JSON
	frameNo   uint64
	lastSeq   any
	lastMove  time.Time
	client    *grpcClient // live only
	actions   []gameAction
	log       []logEntry
	logID     int
	lastPress map[string]time.Time
	contract  contractLatch
	unknown   map[string]bool
	changed   chan struct{} // closed and replaced on every change
	restart   chan struct{}
	wantDemo  bool
	hzCount   int
	hzSince   time.Time
}

func newGameLink(sch *schema, cfg *configStore) *gameLink {
	return &gameLink{
		sch: sch, cfg: cfg,
		status:    linkStatus{State: stConnecting},
		changed:   make(chan struct{}),
		restart:   make(chan struct{}, 1),
		lastPress: map[string]time.Time{},
		unknown:   map[string]bool{},
	}
}

// notify wakes every reader. Call with mu held.
func (g *gameLink) notify() {
	close(g.changed)
	g.changed = make(chan struct{})
}

func (g *gameLink) setState(state, msg string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.status.State == state && g.status.Message == msg {
		return
	}
	g.status.State, g.status.Message = state, msg
	g.notify()
}

// kick drops the current connection and dials again at once.
func (g *gameLink) kick() {
	select {
	case g.restart <- struct{}{}:
	default:
	}
}

func (g *gameLink) setDemo(on bool) {
	g.mu.Lock()
	g.wantDemo = on
	g.mu.Unlock()
	g.kick()
}

func (g *gameLink) run(ctx context.Context) {
	go g.watchdog(ctx)
	attempt := 0
	rejected := map[string]time.Time{}
	for ctx.Err() == nil {
		g.mu.Lock()
		demo := g.wantDemo
		g.mu.Unlock()

		var addr string
		var cands []candidate
		if demo {
			if g.demo == nil {
				d, err := startFakeGame(g.sch, "127.0.0.1:0", "")
				if err != nil {
					g.setState(stOffline, "The demo could not start: "+err.Error())
					g.wait(ctx, 5*time.Second)
					continue
				}
				g.demo = d
			}
			addr, cands = g.demo.addr, []candidate{{"", "demo"}}
		} else {
			addr, cands = g.cfg.dialInfo()
			for i := 0; i < len(cands); { // never repeat a refused passphrase; the game throttles that
				if t, bad := rejected[cands[i].pass]; bad && time.Since(t) < 30*time.Second {
					cands = append(cands[:i:i], cands[i+1:]...)
				} else {
					i++
				}
			}
		}
		g.mu.Lock()
		g.status.Demo, g.status.Addr = demo, addr
		g.mu.Unlock()

		if len(cands) == 0 {
			// Look again now and then: the player may paste or regenerate one.
			g.setState(stPassphrase, "The game refused the passphrase. Copy it again from the game's options and paste it here.")
			if g.wait(ctx, 3*time.Second) {
				rejected = map[string]time.Time{}
			}
			continue
		}

		c := cands[0]
		started := time.Now()
		sctx, cancel := context.WithCancel(ctx)
		done := make(chan error, 1)
		go func() { done <- g.session(sctx, addr, c) }()
		var err error
		kicked := false
		select {
		case err = <-done:
		case <-g.restart:
			kicked = true
			cancel()
			<-done
		}
		cancel()
		g.endSession()
		if ctx.Err() != nil {
			return
		}
		if kicked {
			rejected, attempt = map[string]time.Time{}, 0
			continue
		}
		if grpcCode(err) == codeUnauthenticated {
			rejected[c.pass] = time.Now()
			if len(cands) == 1 {
				msg := "The game refused the passphrase. Copy it again from the game's options and paste it here."
				if c.pass == "" {
					msg = "The game is running and wants its telemetry passphrase. Copy it from the game's options and paste it here."
				}
				g.setState(stPassphrase, msg)
			}
			if g.wait(ctx, 1200*time.Millisecond) { // the game's throttle lasts up to a second
				rejected = map[string]time.Time{}
			}
			continue
		}
		g.setState(stOffline, offlineMessage(err, addr))
		if time.Since(started) > 2*time.Second {
			attempt = 0
		}
		// 1, 2, 4, then 5 s: quick enough to catch a game that just started.
		d := min(time.Second<<min(attempt, 3), 5*time.Second)
		attempt++
		if g.wait(ctx, d+time.Duration(rand.Intn(300))*time.Millisecond) {
			attempt, rejected = 0, map[string]time.Time{}
		}
	}
}

func offlineMessage(err error, addr string) string {
	switch grpcCode(err) {
	case codeUnavailable:
		return "The game has no telemetry passphrase yet. Turn Game Telemetry off and on again in its options."
	case codeUnimplemented:
		return "Something answers on " + addr + ", but it does not offer the telemetry service."
	case codeResourceExhausted:
		return "The game is refusing calls for a moment after wrong passphrases. Trying again."
	case -1:
		if err == nil {
			return "The game closed the connection. Trying again."
		}
		return "Nothing answers on " + addr + ". Start Star Citizen and turn on Game Telemetry in its options."
	}
	return "The game answered with an error: " + err.Error()
}

// wait sleeps, or returns true early when kicked.
func (g *gameLink) wait(ctx context.Context, d time.Duration) bool {
	t := time.NewTimer(d)
	defer t.Stop()
	select {
	case <-ctx.Done():
	case <-t.C:
	case <-g.restart:
		return true
	}
	return false
}

func (g *gameLink) endSession() {
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.client != nil {
		g.client.close()
	}
	g.client, g.frame, g.lastSeq = nil, nil, nil
	g.contract = contractLatch{}
	g.unknown = map[string]bool{}
	g.status.Unknown = nil
	g.status.Hz = 0
	if g.actions != nil || g.status.ActionsOK {
		g.actions, g.status.ActionsOK, g.status.ActionMsg = nil, false, ""
		g.status.ActionRev++
	}
	g.notify()
}

func (g *gameLink) session(ctx context.Context, addr string, c candidate) error {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	client := newGRPCClient(addr, c.pass)
	defer client.close()

	// Asking for the action list doubles as the check of address and passphrase.
	if err := g.refreshActions(ctx, client); err != nil {
		switch grpcCode(err) {
		case -1, codeUnauthenticated, codeUnavailable, codeResourceExhausted:
			return err
		}
	}
	g.mu.Lock()
	g.client = client
	g.status.Source = c.source
	g.lastMove = time.Now()
	g.hzCount, g.hzSince = 0, time.Now()
	g.mu.Unlock()
	g.setState(stWaiting, "Connected. Waiting for the first frame; load into the universe.")

	go func() {
		t := time.NewTicker(actionsEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				_ = g.refreshActions(ctx, client) // the player can switch actions on at any time
			}
		}
	}()

	silent := time.AfterFunc(silentAfter, cancel)
	defer silent.Stop()
	root := g.sch.msgs["TelemetryStreamResponse"]
	return client.stream(ctx, "TelemetryStream", nil, func(b []byte) error {
		silent.Reset(silentAfter)
		seen := map[string]bool{}
		f, err := g.sch.decode(root, b, "", seen)
		if err != nil {
			return fmt.Errorf("a frame did not decode (%w); the game may need a newer schema", err)
		}
		return g.publish(f, seen)
	})
}

func (g *gameLink) publish(f map[string]any, seen map[string]bool) error {
	g.mu.Lock()
	defer g.mu.Unlock()
	now := time.Now()

	header, _ := f["header"].(map[string]any)
	seq := header["sequence"]
	moved := seq == nil || seq != g.lastSeq // a build without headers gets every frame through
	if !moved && g.frame != nil {
		return nil // the same frame again
	}
	g.lastSeq, g.lastMove = seq, now
	g.hzCount++

	g.contract.fold(f)
	if ev, ok := f["events"].(map[string]any); ok {
		list, _ := ev["events"].([]any)
		for _, e := range list {
			m, _ := e.(map[string]any)
			t, _ := m["type"].(string)
			g.logID++
			g.log = append(g.log, logEntry{g.logID, now.UnixMilli(), t})
		}
		if len(g.log) > logSize {
			g.log = append([]logEntry(nil), g.log[len(g.log)-logSize:]...)
		}
	}
	grew := false
	for k := range seen {
		if !g.unknown[k] && len(g.unknown) < 100 {
			g.unknown[k], grew = true, true
		}
	}
	if grew {
		g.status.Unknown = nil
		for k := range g.unknown {
			g.status.Unknown = append(g.status.Unknown, k)
		}
		sort.Strings(g.status.Unknown)
	}

	b, err := json.Marshal(f)
	if err != nil {
		return err
	}
	g.frame = b
	g.frameNo++
	if g.status.State != stLive {
		g.status.State, g.status.Message = stLive, "Live"
	}
	g.notify()
	return nil
}

// watchdog measures the frame rate and notices a stream that froze.
func (g *gameLink) watchdog(ctx context.Context) {
	t := time.NewTicker(time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		g.mu.Lock()
		if g.client != nil {
			if d := time.Since(g.hzSince); d >= 2*time.Second {
				g.status.Hz = float64(int(float64(g.hzCount)/d.Seconds()*10+0.5)) / 10
				g.hzCount, g.hzSince = 0, time.Now()
				g.notify()
			}
			if g.status.State == stLive && time.Since(g.lastMove) > staleAfter {
				g.status.State = stStale
				g.status.Message = "The game stopped sending new frames. The last values are shown."
				g.notify()
			}
		}
		g.mu.Unlock()
	}
}

func (g *gameLink) refreshActions(ctx context.Context, c *grpcClient) error {
	b, err := c.unary(ctx, "ListTriggerableActions", nil)
	var list []gameAction
	msg := ""
	if err == nil {
		var m map[string]any
		m, err = g.sch.decode(g.sch.msgs["ListTriggerableActionsResponse"], b, "", nil)
		if err == nil {
			for _, x := range m["actions"].([]any) {
				a := x.(map[string]any)
				list = append(list, gameAction{a["action_name"].(string), a["category"].(string), a["holdable"].(bool)})
			}
			sort.Slice(list, func(i, j int) bool {
				if list[i].Category != list[j].Category {
					return list[i].Category < list[j].Category
				}
				return list[i].Name < list[j].Name
			})
		}
	}
	switch {
	case err != nil && ctx.Err() != nil:
		return err
	case err != nil:
		msg = "The game did not list its actions: " + err.Error()
	case len(list) == 0:
		msg = "The game accepts no actions. Turn on Game Telemetry Actions in its options."
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	same := len(list) == len(g.actions) && msg == g.status.ActionMsg
	for i := 0; same && i < len(list); i++ {
		same = list[i] == g.actions[i]
	}
	if !same {
		g.actions, g.status.ActionMsg, g.status.ActionsOK = list, msg, len(list) > 0
		g.status.ActionRev++
		g.notify()
	}
	return err
}

type pressError struct {
	http int
	msg  string
}

func (e *pressError) Error() string { return e.msg }

// press sends exactly one action the game itself has listed.
func (g *gameLink) press(ctx context.Context, name string, holdMs int) error {
	g.mu.Lock()
	client := g.client
	var act *gameAction
	for i := range g.actions {
		if g.actions[i].Name == name {
			a := g.actions[i]
			act = &a
		}
	}
	reason := g.status.ActionMsg
	last := g.lastPress[name]
	g.mu.Unlock()

	switch {
	case client == nil:
		return &pressError{http.StatusServiceUnavailable, "Not connected to the game"}
	case act == nil && reason != "":
		return &pressError{http.StatusConflict, reason}
	case act == nil:
		return &pressError{http.StatusConflict, "The game does not offer this action"}
	case holdMs < 0 || holdMs > maxHoldMs:
		return &pressError{http.StatusBadRequest, "A hold lasts 10 seconds at most"}
	case holdMs > 0 && !act.Holdable:
		return &pressError{http.StatusBadRequest, "The game does not let this action be held"}
	case time.Since(last) < sameActionMs:
		return &pressError{http.StatusTooManyRequests, "Pressed too soon after the last one"}
	}
	g.mu.Lock()
	if time.Since(g.lastPress[name]) < sameActionMs {
		g.mu.Unlock()
		return &pressError{http.StatusTooManyRequests, "Pressed too soon after the last one"}
	}
	g.lastPress[name] = time.Now()
	g.mu.Unlock()

	req := map[string]any{"action_name": name}
	if holdMs > 0 {
		req["hold_ms"] = holdMs
	}
	b, err := client.unary(ctx, "TriggerGameAction", g.sch.encode(g.sch.msgs["TriggerGameActionRequest"], req))
	if err != nil {
		return &pressError{http.StatusBadGateway, "The game did not take the action: " + err.Error()}
	}
	m, err := g.sch.decode(g.sch.msgs["TriggerGameActionResponse"], b, "", nil)
	if err != nil {
		return &pressError{http.StatusBadGateway, "The game's answer did not decode"}
	}
	status, _ := m["status"].(string)
	if status == "OK" {
		return nil
	}
	text := map[string]string{
		"UNKNOWN_ACTION":   "The game does not know this action",
		"MAP_INACTIVE":     "Not available in your current situation",
		"RATE_LIMITED":     "Pressed too soon after the last one",
		"FAILED":           "The game could not do this now",
		"HOLD_NOT_ALLOWED": "The game does not let this action be held",
		"FILTERED":         "The game is blocking actions now, for example in a menu",
	}[status]
	if text == "" {
		text = "The game answered " + strings.ToLower(status)
	}
	return &pressError{http.StatusConflict, text}
}

type linkView struct {
	status  linkStatus
	frame   []byte
	frameNo uint64
	logID   int
	log     []logEntry
	changed <-chan struct{}
}

func (g *gameLink) view(afterLog int) linkView {
	g.mu.Lock()
	defer g.mu.Unlock()
	v := linkView{status: g.status, frame: g.frame, frameNo: g.frameNo, logID: g.logID, changed: g.changed}
	v.status.Unknown = append([]string(nil), g.status.Unknown...)
	for _, e := range g.log {
		if e.ID > afterLog {
			v.log = append(v.log, e)
		}
	}
	return v
}

func (g *gameLink) actionList() []gameAction {
	g.mu.Lock()
	defer g.mu.Unlock()
	return append([]gameAction{}, g.actions...)
}

// contractLatch keeps the tracked contract's details, which the game sends once per
// revision, and puts them into every later frame.
type contractLatch struct{ details map[string]any }

func (c *contractLatch) fold(f map[string]any) {
	actor, _ := f["actor"].(map[string]any)
	state, _ := actor["state"].(map[string]any)
	tc, _ := state["tracked_contract"].(map[string]any)
	if tc == nil || fmt.Sprint(tc["revision"]) == "0" {
		c.details = nil
		if state != nil {
			delete(state, "tracked_contract")
		}
		return
	}
	if d, ok := tc["details"].(map[string]any); ok {
		c.details = d
	} else if c.details != nil {
		tc["details"] = c.details
	}
}

var errBadPassphrase = errors.New("a passphrase holds up to 128 plain characters, with no line breaks or accents")

func checkPassphrase(s string) (string, error) {
	s = strings.TrimSpace(s)
	if len(s) > 128 {
		return "", errBadPassphrase
	}
	for i := 0; i < len(s); i++ {
		if s[i] < 0x20 || s[i] > 0x7e {
			return "", errBadPassphrase
		}
	}
	return s, nil
}
