package main

import (
	"bytes"
	"context"
	"encoding/json"
	"io/fs"
	"math"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"reflect"
	"strings"
	"testing"
	"testing/fstest"
	"time"
)

func testSchema(t *testing.T) *schema {
	t.Helper()
	p, _ := fs.Sub(protoFiles, "proto")
	s, err := loadSchema(p)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func TestSchemaReadsEveryDeclaredField(t *testing.T) {
	s := testSchema(t)
	// Count "= N;" lines of the two files: fields plus enum values.
	want := 0
	for _, f := range []string{"api", "types"} {
		b, _ := protoFiles.ReadFile("proto/sc/game/telemetry/v1/" + f + ".proto")
		for _, l := range strings.Split(string(b), "\n") {
			l, _, _ = strings.Cut(l, "//")
			if strings.Contains(l, "=") && !strings.Contains(l, "syntax") {
				want++
			}
		}
	}
	got := 0
	for _, m := range s.msgs {
		got += len(m.Fields)
	}
	for _, e := range s.enums {
		got += len(e.Order)
	}
	if got != want {
		t.Fatalf("parsed %d fields and enum values, the files declare %d", got, want)
	}
	if s.msgs["VehicleMasterModeState"].byNum[1].enum != s.enums["VehicleMasterMode"] {
		t.Fatal("enum not resolved")
	}
	if d := s.msgs["VehicleFlightInstruments"].byNum[1].Doc; d != "Current speed in meters per second" {
		t.Fatalf("doc = %q", d)
	}
}

func TestDecodeRules(t *testing.T) {
	s := testSchema(t)
	m := s.msgs["VehicleFlightInstruments"]
	in := map[string]any{"speed": 12.5, "altitude": math.MaxFloat32, "radar_altitude": math.MaxFloat32, "quantum_fuel": 0.0}
	out, err := s.decode(m, s.encode(m, in), "", nil)
	if err != nil {
		t.Fatal(err)
	}
	if out["speed"] != float32(12.5) || out["altitude"] != nil || out["radar_altitude"] != nil {
		t.Fatalf("%v", out)
	}
	if v, ok := out["quantum_fuel"]; !ok || v != float32(0) {
		t.Fatal("an optional field sent as 0 must be present")
	}
	if _, ok := out["g_meter"]; ok {
		t.Fatal("an unsent message must be absent")
	}
	if out["heading"] != 0 {
		t.Fatal("an unsent plain field reads as 0")
	}
	// packed floats, unknown fields and unknown enum values
	b := []byte{0x12, 8, 0, 0, 0x80, 0x3f, 0, 0, 0, 0x3f, 0x98, 0x06, 1}
	unk := map[string]bool{}
	out, err = s.decode(s.msgs["VehicleShields"], b, "x.", unk)
	if err != nil || !reflect.DeepEqual(out["faces"], []any{float32(1), float32(.5)}) || !unk["x.#99"] {
		t.Fatalf("%v %v %v", out, err, unk)
	}
	out, _ = s.decode(s.msgs["VehicleMasterModeState"], []byte{8, 9}, "", nil)
	if out["mode"] != "UNKNOWN_9" {
		t.Fatal(out["mode"])
	}
	for _, bad := range [][]byte{{0x12, 200}, {0x0d, 1}, {0x12, 3, 1, 2, 3}, {0xff}, {0x0a, 2, 1, 1}} {
		if _, err := s.decode(s.msgs["VehicleShields"], bad, "", nil); err == nil {
			t.Fatalf("%v decoded", bad)
		}
	}
}

func FuzzDecode(f *testing.F) {
	p, _ := fs.Sub(protoFiles, "proto")
	s, _ := loadSchema(p)
	f.Add([]byte{0x12, 8, 0, 0, 0x80, 0x3f, 0, 0, 0, 0x3f})
	f.Fuzz(func(t *testing.T, b []byte) {
		if m, err := s.decode(s.msgs["TelemetryStreamResponse"], b, "", map[string]bool{}); err == nil {
			if _, err := json.Marshal(m); err != nil {
				t.Fatal(err)
			}
		}
	})
}

type rig struct {
	link *gameLink
	game *fakeGame
	srv  *server
	cfg  *configStore
}

func newRig(t *testing.T, pass string) *rig {
	t.Helper()
	s := testSchema(t)
	g, err := startFakeGame(s, "127.0.0.1:0", "right one")
	if err != nil {
		t.Fatal(err)
	}
	dir := t.TempDir()
	cfg, err := openConfig(dir)
	if err != nil {
		t.Fatal(err)
	}
	_ = cfg.update(func(c *config) { c.Addr, c.Passphrase = g.addr, pass })
	lay, _ := openLayout(dir)
	link := newGameLink(s, cfg)
	srv := newServer(link, cfg, lay, s.describe("TelemetryStreamResponse"), fstest.MapFS{"index.html": {Data: []byte("hi")}}, 8742)
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(func() { cancel(); g.srv.Close() })
	go link.run(ctx)
	return &rig{link, g, srv, cfg}
}

func (r *rig) waitState(t *testing.T, want string) {
	t.Helper()
	for end := time.Now().Add(12 * time.Second); time.Now().Before(end); time.Sleep(20 * time.Millisecond) {
		if r.link.view(0).status.State == want {
			return
		}
	}
	t.Fatalf("state is %+v, want %s", r.link.view(0).status, want)
}

func TestLiveFrameAndActions(t *testing.T) {
	r := newRig(t, "right one")
	r.waitState(t, stLive)
	var f map[string]any
	if err := json.Unmarshal(r.link.view(0).frame, &f); err != nil {
		t.Fatal(err)
	}
	if f["actor"].(map[string]any)["state"].(map[string]any)["player_name"] != "Demo_Pilot" {
		t.Fatal("no player name")
	}
	if len(r.link.actionList()) != len(knownActions) {
		t.Fatal("actions not listed")
	}
	ctx := context.Background()
	if err := r.link.press(ctx, "mobiglas", 0); err != nil {
		t.Fatal(err)
	}
	if err := r.link.press(ctx, "mobiglas", 0); err == nil {
		t.Fatal("a repeat within 200 ms must be refused")
	}
	if err := r.link.press(ctx, "v_not_real", 0); err == nil {
		t.Fatal("unlisted action sent")
	}
	if err := r.link.press(ctx, "emote_wave", 500); err == nil {
		t.Fatal("hold of a tap-only action sent")
	}
	if err := r.link.press(ctx, "foip_pushtotalk", 500); err != nil {
		t.Fatal(err)
	}
	if err := r.link.press(ctx, "v_lights", 0); err == nil || !strings.Contains(err.Error(), "current situation") {
		t.Fatalf("ship action on foot: %v", err)
	}
	r.game.mu.Lock()
	defer r.game.mu.Unlock()
	if !reflect.DeepEqual(r.game.presses, []string{"mobiglas", "foip_pushtotalk"}) {
		t.Fatalf("the game saw %v", r.game.presses)
	}
}

func TestWrongThenRightPassphrase(t *testing.T) {
	r := newRig(t, "wrong one")
	r.waitState(t, stPassphrase)
	_ = r.cfg.update(func(c *config) { c.Passphrase = "right one" })
	r.link.kick()
	r.waitState(t, stLive)
	r.game.mu.Lock()
	r.game.passphrase = "regenerated"
	r.game.mu.Unlock()
	r.waitState(t, stPassphrase)
}

func TestFrozenStreamGoesStale(t *testing.T) {
	r := newRig(t, "right one")
	r.waitState(t, stLive)
	r.game.mu.Lock()
	r.game.freeze = true
	r.game.mu.Unlock()
	r.waitState(t, stStale)
	r.game.mu.Lock()
	r.game.freeze = false
	r.game.mu.Unlock()
	r.waitState(t, stLive)
}

func TestReconnectAfterGameRestarts(t *testing.T) {
	r := newRig(t, "right one")
	r.waitState(t, stLive)
	addr := r.game.addr
	r.game.srv.Close()
	r.waitState(t, stOffline)
	g, err := startFakeGame(r.link.sch, addr, "right one")
	if err != nil {
		t.Skip(err)
	}
	defer g.srv.Close()
	r.waitState(t, stLive)
}

func TestContractDetailsAreKept(t *testing.T) {
	var c contractLatch
	mk := func(rev int, title string) map[string]any {
		tc := map[string]any{"revision": rev}
		if title != "" {
			tc["details"] = map[string]any{"title": title}
		}
		return map[string]any{"actor": map[string]any{"state": map[string]any{"tracked_contract": tc}}}
	}
	title := func(f map[string]any) any {
		tc, _ := f["actor"].(map[string]any)["state"].(map[string]any)["tracked_contract"].(map[string]any)
		d, _ := tc["details"].(map[string]any)
		return d["title"]
	}
	for i, x := range []struct {
		rev         int
		sent, shown string
	}{{1, "A", "A"}, {1, "", "A"}, {2, "", "A"}, {2, "B", "B"}, {0, "", ""}, {3, "", ""}} {
		f := mk(x.rev, x.sent)
		c.fold(f)
		if got := title(f); (got == nil && x.shown != "") || (got != nil && got != x.shown) {
			t.Fatalf("step %d: %v", i, got)
		}
	}
	c.fold(map[string]any{}) // no actor: must not panic
}

func TestGuard(t *testing.T) {
	r := newRig(t, "right one")
	do := func(method, path, remote, host string, h map[string]string, body string) int {
		q := httptest.NewRequest(method, "http://x"+path, strings.NewReader(body))
		q.RemoteAddr, q.Host = remote, host
		for k, v := range h {
			q.Header.Set(k, v)
		}
		w := httptest.NewRecorder()
		r.srv.ServeHTTP(w, q)
		return w.Code
	}
	const local, lan = "127.0.0.1:5000", "192.168.1.9:5000"
	ok := map[string]string{"X-Repeater": "1", "Origin": "http://127.0.0.1:8742"}
	cases := []struct {
		name, method, path, remote, host string
		h                                map[string]string
		want                             int
	}{
		{"page", "GET", "/", local, "127.0.0.1:8742", nil, 200},
		{"localhost", "GET", "/api/me", local, "localhost:8742", nil, 200},
		{"dns rebinding", "GET", "/api/me", local, "evil.example:8742", nil, 421},
		{"wrong port", "GET", "/api/me", local, "127.0.0.1:80", nil, 421},
		{"cross-site read", "GET", "/api/me", local, "127.0.0.1:8742", map[string]string{"Sec-Fetch-Site": "cross-site"}, 403},
		{"press without header", "POST", "/api/press", local, "127.0.0.1:8742", nil, 403},
		{"press from other site", "POST", "/api/press", local, "127.0.0.1:8742", map[string]string{"X-Repeater": "1", "Origin": "https://evil.example"}, 403},
		{"press from null origin", "POST", "/api/press", local, "127.0.0.1:8742", map[string]string{"X-Repeater": "1", "Origin": "null"}, 403},
		{"other device, not one of our addresses", "GET", "/", lan, "192.168.1.2:8742", nil, 421},
	}
	for _, c := range cases {
		if got := do(c.method, c.path, c.remote, c.host, c.h, "{}"); got != c.want {
			t.Errorf("%s: %d, want %d", c.name, got, c.want)
		}
	}
	r.srv.lanAddrs = []string{"192.168.1.2"}
	const lanHost = "192.168.1.2:8742"
	if got := do("GET", "/", lan, lanHost, nil, ""); got != 403 {
		t.Errorf("LAN off: %d", got)
	}
	_ = r.cfg.update(func(c *config) { c.LAN, c.PairKey = true, "abc123" })
	lanOK := map[string]string{"X-Repeater": "1", "Origin": "http://" + lanHost}
	if got := do("GET", "/api/stream", lan, lanHost, nil, ""); got != 401 {
		t.Errorf("unpaired stream: %d", got)
	}
	if got := do("POST", "/api/pair", lan, lanHost, lanOK, `{"key":"nope"}`); got != 401 {
		t.Errorf("wrong key: %d", got)
	}
	q := httptest.NewRequest("POST", "http://x/api/pair", strings.NewReader(`{"key":"ABC123 "}`))
	q.RemoteAddr, q.Host = lan, lanHost
	q.Header.Set("X-Repeater", "1")
	w := httptest.NewRecorder()
	r.srv.ServeHTTP(w, q)
	ck := w.Result().Cookies()
	if w.Code != 200 || len(ck) != 1 || !ck[0].HttpOnly {
		t.Fatalf("pairing: %d %v", w.Code, ck)
	}
	lanOK["Cookie"] = ck[0].Name + "=" + ck[0].Value
	if got := do("GET", "/api/me", lan, lanHost, lanOK, ""); got != 200 {
		t.Errorf("paired: %d", got)
	}
	if got := do("GET", "/api/setup", lan, lanHost, lanOK, ""); got != 403 {
		t.Errorf("setup from another device: %d", got)
	}
	if got := do("POST", "/api/press", lan, lanHost, lanOK, `{"action":"mobiglas"}`); got != 403 {
		t.Errorf("press while watch-only: %d", got)
	}
	for i := 0; i < 12; i++ {
		do("POST", "/api/pair", lan, lanHost, lanOK, `{"key":"nope"}`)
	}
	if got := do("POST", "/api/pair", lan, lanHost, lanOK, `{"key":"abc123"}`); got != 429 {
		t.Errorf("guessing is not slowed: %d", got)
	}
	if got := do("PUT", "/api/setup", local, "127.0.0.1:8742", ok, `{"addr":"nonsense"}`); got != 400 {
		t.Errorf("bad address: %d", got)
	}
	// the passphrase must never be readable
	q = httptest.NewRequest("GET", "http://x/api/setup", nil)
	q.RemoteAddr, q.Host = local, "127.0.0.1:8742"
	w = httptest.NewRecorder()
	r.srv.ServeHTTP(w, q)
	if bytes.Contains(w.Body.Bytes(), []byte("right one")) {
		t.Error("setup shows the passphrase")
	}
}

func TestLayoutConflictAndRestore(t *testing.T) {
	r := newRig(t, "right one")
	put := func(rev int, body string) int {
		b, _ := json.Marshal(map[string]any{"rev": rev, "layout": json.RawMessage(body)})
		q := httptest.NewRequest("PUT", "http://x/api/layout", bytes.NewReader(b))
		q.RemoteAddr, q.Host = "127.0.0.1:1", "127.0.0.1:8742"
		q.Header.Set("X-Repeater", "1")
		w := httptest.NewRecorder()
		r.srv.ServeHTTP(w, q)
		return w.Code
	}
	rev, _ := r.srv.layout.rev()
	if c := put(rev, `{"pages":[{"name":"A"}]}`); c != http.StatusOK {
		t.Fatal(c)
	}
	if c := put(rev, `{"pages":[{"name":"B"}]}`); c != http.StatusConflict {
		t.Fatal("an old copy overwrote a newer one", c)
	}
	if c := put(rev+1, `{"pages":[]}`); c != http.StatusBadRequest {
		t.Fatal(c)
	}
	l, err := openLayout(r.cfg.dir)
	if err != nil || !bytes.Contains(l.data, []byte(`"A"`)) {
		t.Fatal("not saved", err)
	}
}

func TestFindsPassphrase(t *testing.T) {
	root := filepath.Join(t.TempDir(), "LIVE")
	prof := filepath.Join(root, "user", "client", "0", "Profiles", "Default")
	_ = os.MkdirAll(prof, 0o755)
	_ = os.WriteFile(filepath.Join(prof, "attributes.xml"), []byte("\uFEFF<?xml version=\"1.0\" encoding=\"utf-8\"?>\n<Attributes Version=\"30\">\n <Attr name=\"Other\" value=\"1\"/>\n <Attr name=\"GameTelemetryPassphrase\" value=\"a&amp;b c\"/>\n</Attributes>"), 0o644)
	_ = os.WriteFile(filepath.Join(root, "user.cfg"), []byte("\uFEFF; note\r\nServer.Game.Telemetry.Passphrase = \"from cfg\"\r\ngrpc.client.server.port=3000\r\n"), 0o644)
	cfg, _ := openConfig(t.TempDir())
	_ = cfg.update(func(c *config) { c.GameFolder = root })
	addr, c := cfg.dialInfo()
	want := []candidate{{"from cfg", "LIVE user.cfg"}, {"a&b c", "LIVE player profile"}}
	if addr != "127.0.0.1:3000" || !reflect.DeepEqual(c, want) {
		t.Fatalf("%s %+v", addr, c)
	}
}
