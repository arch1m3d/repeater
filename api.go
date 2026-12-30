package main

// The web side: the page, a live stream for it, layouts, and presses.
//
// Who may do what:
//   - Requests from this computer are trusted, once the Host and Origin headers show that
//     they come from our own page (this stops other websites and DNS rebinding).
//   - Other devices need the LAN switch, a private-network address and a paired cookie.
//     They never see or change connection settings, and press actions only if allowed.

import (
	"bytes"
	"context"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"sync"
	"time"
)

const cookieName = "repeater_device"
const maxLayoutBytes = 2 << 20

type server struct {
	link   *gameLink
	cfg    *configStore
	layout *layoutStore
	fields []fieldInfo
	port   int
	mux    *http.ServeMux

	mu       sync.Mutex
	lan      []*http.Server
	lanAddrs []string
	pairFail []time.Time
	touch    touchHub
	panel    *touchPanel

	lanEpoch chan struct{} // closed when LAN access or pairing changes, to end remote streams
}

func newServer(link *gameLink, cfg *configStore, layout *layoutStore, fields []fieldInfo, web fs.FS, port int) *server {
	s := &server{link: link, cfg: cfg, layout: layout, fields: fields, port: port, mux: http.NewServeMux(), lanEpoch: make(chan struct{})}
	files := http.FileServerFS(web)
	s.mux.HandleFunc("GET /", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Cache-Control", "no-cache")
		files.ServeHTTP(w, r)
	})
	s.mux.HandleFunc("GET /api/stream", s.stream)
	s.mux.HandleFunc("GET /api/schema", func(w http.ResponseWriter, r *http.Request) { reply(w, s.fields) })
	s.mux.HandleFunc("GET /api/actions", func(w http.ResponseWriter, r *http.Request) {
		reply(w, map[string]any{"live": s.link.actionList(), "known": knownActions})
	})
	s.mux.HandleFunc("POST /api/press", s.press)
	s.mux.HandleFunc("GET /api/layout", s.getLayout)
	s.mux.HandleFunc("PUT /api/layout", s.putLayout)
	s.mux.HandleFunc("GET /api/me", func(w http.ResponseWriter, r *http.Request) {
		local := isLocal(r)
		reply(w, map[string]any{"local": local, "canPress": local || s.cfg.get().LANActions, "version": version})
	})
	s.mux.HandleFunc("POST /api/pair", s.pair)
	s.mux.HandleFunc("GET /api/setup", localOnly(s.getSetup))
	s.mux.HandleFunc("PUT /api/setup", localOnly(s.putSetup))
	s.mux.HandleFunc("POST /api/reconnect", localOnly(func(w http.ResponseWriter, r *http.Request) { s.link.kick(); reply(w, nil) }))
	s.mux.HandleFunc("POST /api/demo", localOnly(func(w http.ResponseWriter, r *http.Request) {
		var in struct{ On bool }
		if !readBody(w, r, &in, 1<<10) {
			return
		}
		s.link.setDemo(in.On)
		reply(w, nil)
	}))
	s.panel = newTouchPanel("http://127.0.0.1:"+strconv.Itoa(port)+"/", cfg.dir, &s.touch)
	s.mux.HandleFunc("GET /api/touch", localOnly(s.touches))
	s.mux.HandleFunc("POST /api/panel", localOnly(s.panelSwitch))
	s.mux.HandleFunc("POST /api/unpair", localOnly(func(w http.ResponseWriter, r *http.Request) {
		if err := s.cfg.update(func(c *config) { c.Devices, c.PairKey = nil, newPairKey() }); err != nil {
			fail(w, 500, "Could not save: "+err.Error())
			return
		}
		s.dropRemote()
		s.getSetup(w, r)
	}))
	return s
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	if v == nil {
		v = map[string]bool{"ok": true}
	}
	_ = json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, code int, msg string) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(code)
	_ = json.NewEncoder(w).Encode(map[string]string{"error": msg})
}

func readBody(w http.ResponseWriter, r *http.Request, into any, limit int64) bool {
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, limit))
	if err != nil {
		fail(w, http.StatusRequestEntityTooLarge, "Too large")
		return false
	}
	if err := json.Unmarshal(b, into); err != nil {
		fail(w, http.StatusBadRequest, "Not valid JSON")
		return false
	}
	return true
}

func isLocal(r *http.Request) bool {
	h, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return false
	}
	ip := net.ParseIP(h)
	return ip != nil && ip.IsLoopback()
}

func localOnly(h http.HandlerFunc) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		if !isLocal(r) {
			fail(w, http.StatusForbidden, "Only on the computer that runs the game")
			return
		}
		h(w, r)
	}
}

func (s *server) hostOK(r *http.Request) bool {
	h := r.Host
	if name, port, err := net.SplitHostPort(h); err == nil {
		if port != strconv.Itoa(s.port) {
			return false
		}
		h = name
	}
	if isLocal(r) {
		return strings.EqualFold(h, "localhost") || h == "127.0.0.1" || h == "::1"
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	for _, a := range s.lanAddrs {
		if h == a {
			return true
		}
	}
	return false
}

func (s *server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	hd := w.Header()
	hd.Set("Content-Security-Policy", "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; manifest-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'")
	hd.Set("X-Content-Type-Options", "nosniff")
	hd.Set("Referrer-Policy", "no-referrer")
	hd.Set("Cross-Origin-Resource-Policy", "same-origin")

	if !s.hostOK(r) {
		fail(w, http.StatusMisdirectedRequest, "Unknown host name")
		return
	}
	api := strings.HasPrefix(r.URL.Path, "/api/")
	if api {
		if site := r.Header.Get("Sec-Fetch-Site"); site != "" && site != "same-origin" && site != "none" {
			fail(w, http.StatusForbidden, "Other websites may not use this")
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			// A custom header cannot be sent across origins without permission we never give.
			o, err := url.Parse(r.Header.Get("Origin"))
			if r.Header.Get("X-Repeater") != "1" || err != nil || (o.Host != "" && o.Host != r.Host) || r.Header.Get("Origin") == "null" {
				fail(w, http.StatusForbidden, "Other websites may not use this")
				return
			}
		}
	}
	if !isLocal(r) {
		c := s.cfg.get()
		if !c.LAN {
			fail(w, http.StatusForbidden, "Other devices are switched off")
			return
		}
		if api && r.URL.Path != "/api/pair" && !paired(r, c.Devices) {
			fail(w, http.StatusUnauthorized, "This device is not paired")
			return
		}
	}
	s.mux.ServeHTTP(w, r)
}

func paired(r *http.Request, devices []string) bool {
	ck, err := r.Cookie(cookieName)
	if err != nil {
		return false
	}
	h, ok := []byte(hashToken(ck.Value)), 0
	for _, d := range devices {
		ok |= subtle.ConstantTimeCompare(h, []byte(d))
	}
	return ok == 1
}

func (s *server) pair(w http.ResponseWriter, r *http.Request) {
	var in struct{ Key string }
	if !readBody(w, r, &in, 1<<10) {
		return
	}
	s.mu.Lock()
	recent := s.pairFail[:0]
	for _, t := range s.pairFail {
		if time.Since(t) < time.Minute {
			recent = append(recent, t)
		}
	}
	s.pairFail = recent
	tooMany := len(recent) >= 10
	s.mu.Unlock()
	if tooMany {
		fail(w, http.StatusTooManyRequests, "Too many wrong keys. Wait a minute.")
		return
	}
	key := s.cfg.get().PairKey
	if key == "" || subtle.ConstantTimeCompare([]byte(strings.ToLower(strings.TrimSpace(in.Key))), []byte(key)) != 1 {
		s.mu.Lock()
		s.pairFail = append(s.pairFail, time.Now())
		s.mu.Unlock()
		fail(w, http.StatusUnauthorized, "That pairing key is not right")
		return
	}
	token := newToken()
	if err := s.cfg.update(func(c *config) {
		c.Devices = append(c.Devices, hashToken(token))
		if len(c.Devices) > 20 {
			c.Devices = c.Devices[len(c.Devices)-20:]
		}
	}); err != nil {
		fail(w, 500, "Could not save the pairing")
		return
	}
	http.SetCookie(w, &http.Cookie{Name: cookieName, Value: token, Path: "/", MaxAge: 365 * 86400, HttpOnly: true, SameSite: http.SameSiteStrictMode})
	reply(w, nil)
}

func (s *server) press(w http.ResponseWriter, r *http.Request) {
	if !isLocal(r) && !s.cfg.get().LANActions {
		fail(w, http.StatusForbidden, "This device may only watch. Allow buttons for other devices on the game computer.")
		return
	}
	var in struct {
		Action string
		HoldMs int
	}
	if !readBody(w, r, &in, 1<<10) {
		return
	}
	if err := s.link.press(r.Context(), in.Action, in.HoldMs); err != nil {
		code := http.StatusInternalServerError
		var p *pressError
		if errors.As(err, &p) {
			code = p.http
		}
		fail(w, code, err.Error())
		return
	}
	reply(w, nil)
}

// stream sends server-sent events: status, layout version, game log, and the newest frame.
// A slow reader skips frames instead of falling behind.
func (s *server) stream(w http.ResponseWriter, r *http.Request) {
	rc := http.NewResponseController(w)
	hz, _ := strconv.Atoi(r.URL.Query().Get("hz"))
	if hz < 1 || hz > 60 {
		hz = 60
	}
	gap := time.Second / time.Duration(hz)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	s.mu.Lock()
	epoch := s.lanEpoch
	s.mu.Unlock()
	if isLocal(r) {
		epoch = nil
	}

	var buf bytes.Buffer
	event := func(name string, data []byte) {
		fmt.Fprintf(&buf, "event: %s\ndata: ", name)
		buf.Write(bytes.TrimSpace(data))
		buf.WriteString("\n\n")
	}
	var lastStatus []byte
	var lastFrame uint64
	lastLog, lastLayout := 0, -1
	hadFrame := true
	first := true
	ping := time.NewTicker(10 * time.Second)
	defer ping.Stop()
	for {
		v := s.link.view(lastLog)
		layoutRev, layoutChanged := s.layout.rev()
		buf.Reset()
		if st, _ := json.Marshal(v.status); !bytes.Equal(st, lastStatus) {
			event("status", st)
			lastStatus = st
		}
		if layoutRev != lastLayout {
			event("layout", []byte(strconv.Itoa(layoutRev)))
			lastLayout = layoutRev
		}
		if len(v.log) > 0 {
			b, _ := json.Marshal(map[string]any{"entries": v.log, "history": first})
			event("log", b)
			lastLog = v.logID
		}
		if v.frame != nil && v.frameNo != lastFrame {
			event("frame", v.frame)
			lastFrame, hadFrame = v.frameNo, true
		} else if v.frame == nil && hadFrame {
			event("noframe", []byte("0"))
			hadFrame = false
		}
		first = false
		if buf.Len() > 0 {
			_ = rc.SetWriteDeadline(time.Now().Add(15 * time.Second))
			if _, err := w.Write(buf.Bytes()); err != nil {
				return
			}
			if err := rc.Flush(); err != nil {
				return
			}
			select { // hold the rate this device asked for
			case <-r.Context().Done():
				return
			case <-time.After(gap - 2*time.Millisecond):
			}
		}
		select {
		case <-r.Context().Done():
			return
		case <-epoch:
			return
		case <-v.changed:
		case <-layoutChanged:
		case <-ping.C:
			_ = rc.SetWriteDeadline(time.Now().Add(15 * time.Second))
			if _, err := io.WriteString(w, ": still here\n\n"); err != nil {
				return
			}
			_ = rc.Flush()
		}
	}
}

// ---------------------------------------------------------------- layout

type layoutStore struct {
	dir     string
	mu      sync.Mutex
	data    []byte // nil = the page's own default
	version int
	changed chan struct{}
}

func openLayout(dir string) (*layoutStore, error) {
	l := &layoutStore{dir: dir, changed: make(chan struct{}), version: int(time.Now().UnixMilli())}
	b, err := os.ReadFile(filepath.Join(dir, "layout.json"))
	if errors.Is(err, os.ErrNotExist) {
		return l, nil
	}
	if err != nil {
		return nil, err
	}
	if !json.Valid(b) {
		bad := filepath.Join(dir, "layout-damaged-"+time.Now().Format("20060102-150405")+".json")
		_ = os.Rename(filepath.Join(dir, "layout.json"), bad)
		fmt.Println("layout.json was damaged; it is now", bad)
		return l, nil
	}
	l.data = b
	return l, nil
}

func (l *layoutStore) rev() (int, <-chan struct{}) {
	l.mu.Lock()
	defer l.mu.Unlock()
	return l.version, l.changed
}

func (s *server) getLayout(w http.ResponseWriter, r *http.Request) {
	s.layout.mu.Lock()
	defer s.layout.mu.Unlock()
	d := json.RawMessage("null")
	if s.layout.data != nil {
		d = s.layout.data
	}
	reply(w, map[string]any{"rev": s.layout.version, "layout": d})
}

func (s *server) putLayout(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Rev    int
		Layout json.RawMessage
	}
	if !readBody(w, r, &in, maxLayoutBytes) {
		return
	}
	var shape struct{ Pages []json.RawMessage }
	if json.Unmarshal(in.Layout, &shape) != nil || len(shape.Pages) == 0 {
		fail(w, http.StatusBadRequest, "A layout needs at least one page")
		return
	}
	l := s.layout
	l.mu.Lock()
	defer l.mu.Unlock()
	if in.Rev != l.version {
		fail(w, http.StatusConflict, "Another device changed the layout in the meantime")
		return
	}
	var pretty bytes.Buffer
	if err := json.Indent(&pretty, in.Layout, "", " "); err != nil {
		fail(w, http.StatusBadRequest, "Not valid JSON")
		return
	}
	l.backup()
	if err := writeFileAtomic(filepath.Join(l.dir, "layout.json"), pretty.Bytes()); err != nil {
		fail(w, 500, "Could not save the layout: "+err.Error())
		return
	}
	l.data = pretty.Bytes()
	l.version++
	close(l.changed)
	l.changed = make(chan struct{})
	reply(w, map[string]int{"rev": l.version})
}

// backup keeps one copy per hour at most, and the newest ten.
func (l *layoutStore) backup() {
	if l.data == nil {
		return
	}
	dir := filepath.Join(l.dir, "layout-backups")
	if os.MkdirAll(dir, 0o700) != nil {
		return
	}
	name := filepath.Join(dir, "layout-"+time.Now().Format("2006-01-02-15")+"h.json")
	if _, err := os.Stat(name); err != nil {
		_ = writeFileAtomic(name, l.data)
	}
	old, _ := filepath.Glob(filepath.Join(dir, "layout-*.json"))
	sort.Strings(old)
	for len(old) > 10 {
		_ = os.Remove(old[0])
		old = old[1:]
	}
}

// ---------------------------------------------------------------- setup and other devices

func (s *server) getSetup(w http.ResponseWriter, r *http.Request) {
	c := s.cfg.get()
	s.mu.Lock()
	addrs := append([]string{}, s.lanAddrs...)
	s.mu.Unlock()
	var urls []string
	if c.LAN {
		for _, a := range addrs {
			urls = append(urls, "http://"+net.JoinHostPort(a, strconv.Itoa(s.port))+"/#pair="+c.PairKey)
		}
	}
	roots := gameRoots(c.GameFolder)
	reply(w, map[string]any{ // the passphrase itself never leaves this process
		"hasPassphrase": c.Passphrase != "", "addr": c.Addr, "gameFolder": c.GameFolder, "foundFolders": roots,
		"lan": c.LAN, "lanActions": c.LANActions, "openOnStart": c.OpenOnStart, "openDisplay": c.OpenDisplay, "openCockpit": c.OpenCockpit, "devices": len(c.Devices),
		"pairUrls": urls, "dataFolder": s.cfg.dir,
	})
}

func (s *server) putSetup(w http.ResponseWriter, r *http.Request) {
	var in struct {
		Passphrase, Addr, GameFolder *string
		LAN, LANActions, OpenOnStart *bool
		OpenDisplay                  *bool
		OpenCockpit                  *bool
	}
	if !readBody(w, r, &in, 16<<10) {
		return
	}
	redial := false
	if in.Passphrase != nil {
		p, err := checkPassphrase(*in.Passphrase)
		if err != nil {
			fail(w, http.StatusBadRequest, "A"+err.Error()[1:])
			return
		}
		in.Passphrase, redial = &p, true
	}
	if in.Addr != nil {
		a := strings.TrimSpace(*in.Addr)
		if a != "" {
			host, port, err := net.SplitHostPort(a)
			n, perr := strconv.Atoi(port)
			if err != nil || perr != nil || host == "" || n < 1 || n > 65535 || strings.ContainsAny(host, "/?#@ ") {
				fail(w, http.StatusBadRequest, "Write the address as 127.0.0.1:2942")
				return
			}
		}
		in.Addr, redial = &a, true
	}
	if in.GameFolder != nil {
		f := strings.Trim(strings.TrimSpace(*in.GameFolder), `"`)
		if f != "" && !isDir(f) {
			fail(w, http.StatusBadRequest, "That folder does not exist")
			return
		}
		in.GameFolder, redial = &f, true
	}
	err := s.cfg.update(func(c *config) {
		set(&c.Passphrase, in.Passphrase)
		set(&c.Addr, in.Addr)
		set(&c.GameFolder, in.GameFolder)
		set(&c.LAN, in.LAN)
		set(&c.LANActions, in.LANActions)
		set(&c.OpenOnStart, in.OpenOnStart)
		set(&c.OpenDisplay, in.OpenDisplay)
		set(&c.OpenCockpit, in.OpenCockpit)
		if c.LAN && c.PairKey == "" {
			c.PairKey = newPairKey()
		}
	})
	if err != nil {
		fail(w, 500, "Could not save: "+err.Error())
		return
	}
	if in.LAN != nil {
		s.applyLAN()
	}
	if redial {
		s.link.kick()
	}
	s.getSetup(w, r)
}

func set[T any](dst *T, src *T) {
	if src != nil {
		*dst = *src
	}
}

func (s *server) dropRemote() {
	s.mu.Lock()
	defer s.mu.Unlock()
	close(s.lanEpoch)
	s.lanEpoch = make(chan struct{})
}

// applyLAN opens or closes one listener per private address of this computer.
func (s *server) applyLAN() {
	s.mu.Lock()
	old := s.lan
	s.lan, s.lanAddrs = nil, nil
	s.mu.Unlock()
	s.dropRemote()
	for _, h := range old {
		_ = h.Close()
	}
	if !s.cfg.get().LAN {
		return
	}
	for _, ip := range privateAddrs() {
		ln, err := net.Listen("tcp4", net.JoinHostPort(ip, strconv.Itoa(s.port)))
		if err != nil {
			fmt.Println("Other devices cannot use", ip+":", err)
			continue
		}
		h := &http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}
		s.mu.Lock()
		s.lan = append(s.lan, h)
		s.lanAddrs = append(s.lanAddrs, ip)
		s.mu.Unlock()
		go func() { _ = h.Serve(ln) }()
	}
}

func privateAddrs() []string {
	var out []string
	ifs, _ := net.Interfaces()
	for _, i := range ifs {
		if i.Flags&net.FlagUp == 0 || i.Flags&net.FlagLoopback != 0 {
			continue
		}
		addrs, _ := i.Addrs()
		for _, a := range addrs {
			if n, ok := a.(*net.IPNet); ok && n.IP.To4() != nil && n.IP.IsPrivate() {
				out = append(out, n.IP.String())
			}
		}
	}
	// Virtual adapters (WSL, VirtualBox, VPN) have addresses too. The one this computer uses to
	// reach the outside goes first. Connecting a UDP socket only asks for the route; nothing is sent.
	if c, err := net.Dial("udp4", "192.0.2.1:9"); err == nil {
		main := c.LocalAddr().(*net.UDPAddr).IP.String()
		c.Close()
		sort.SliceStable(out, func(i, j int) bool { return out[i] == main && out[j] != main })
	}
	return out
}

// followNetwork opens the listeners again when the computer gets another address.
func (s *server) followNetwork(ctx context.Context) {
	last := strings.Join(privateAddrs(), " ")
	t := time.NewTicker(20 * time.Second)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		}
		if now := strings.Join(privateAddrs(), " "); now != last {
			last = now
			if s.cfg.get().LAN {
				s.applyLAN()
			}
		}
	}
}

func (s *server) serve(ctx context.Context, ln net.Listener) error {
	h := &http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}
	go func() { <-ctx.Done(); _ = h.Close() }()
	return h.Serve(ln)
}
