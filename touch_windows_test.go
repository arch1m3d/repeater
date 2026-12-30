package main

// Needs a desktop, Microsoft Edge and nothing else on the screen, so it runs only when asked:
// REPEATER_PANEL_TEST=1 go test -run TestTouchPanel -v

import (
	"context"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"testing"
	"time"
	"unsafe"
)

var (
	tInitTouch = user32.NewProc("InitializeTouchInjection")
	tInject    = user32.NewProc("InjectTouchInput")
	tFromPoint = user32.NewProc("WindowFromPoint")
	tClip      = user32.NewProc("ClipCursor")
	tSetFront  = user32.NewProc("SetForegroundWindow")
	tFind      = user32.NewProc("FindWindowW")
	tKeybd     = user32.NewProc("keybd_event")
	tSetCursor = user32.NewProc("SetCursorPos")
	tGetCursor = user32.NewProc("GetCursorPos")
)

// TestMain also plays the game: a window that writes down when it gets and loses the focus.
func TestMain(m *testing.M) {
	if panelProgram() {
		return
	}
	if f := os.Getenv("REPEATER_FAKE_GAME"); f != "" {
		standInGame(f)
		return
	}
	os.Exit(m.Run())
}

func standInGame(file string) {
	runtime.LockOSThread()
	realPixels()
	out, _ := os.Create(file)
	name := syscall.StringToUTF16Ptr("FakeGame")
	proc := syscall.NewCallback(func(h, msg, w, l uintptr) uintptr {
		switch msg {
		case 0x0008:
			fmt.Fprintln(out, "lost keyboard")
		case 0x001C:
			fmt.Fprintln(out, "active", w)
		case 0x0100:
			fmt.Fprintln(out, "key", w)
		}
		r, _, _ := pDefWindowProc.Call(h, msg, w, l)
		return r
	})
	c := wndClass{proc: proc, name: name, background: 6}
	c.size = uint32(unsafe.Sizeof(c))
	pRegisterClass.Call(uintptr(unsafe.Pointer(&c)))
	h, _, _ := pCreateWindow.Call(0, uintptr(unsafe.Pointer(name)), uintptr(unsafe.Pointer(name)), 0x90000000, 0, 0, 500, 400, 0, 0, 0, 0)
	tKeybd.Call(0x12, 0, 0, 0) // Alt allows a program to take the foreground
	tSetFront.Call(h)
	tKeybd.Call(0x12, 0, 2, 0)
	go func() { // hold the mouse pointer in the window, as a game in flight does
		runtime.LockOSThread()
		for ; ; time.Sleep(5 * time.Millisecond) {
			if f, _, _ := pGetForeground.Call(); f == h {
				tClip.Call(uintptr(unsafe.Pointer(&rect{100, 100, 102, 102})))
			}
		}
	}()
	for i := 0; i < runtime.NumCPU(); i++ { // and use every core
		go func() {
			for x := 1; ; x++ {
				_ = x * x
			}
		}()
	}
	messageLoop()
}

type touchInfo struct {
	kind, id, frame, flags       uint32
	device, target               uintptr
	x, y, hx, hy, rx, ry, qx, qy int32
	time, history, data, keys    uint32
	perf                         uint64
	change, _                    uint32
	touchFlags, mask             uint32
	contact, contactRaw          rect
	orientation, pressure        uint32
}

func inject(t *testing.T, x, y int32, flags uint32) {
	t.Helper()
	c := touchInfo{kind: 2, id: 0, flags: flags, x: x, y: y, mask: 7, contact: rect{x - 3, y - 3, x + 3, y + 3}, orientation: 90, pressure: 32000}
	if ok, _, err := tInject.Call(1, uintptr(unsafe.Pointer(&c))); ok == 0 {
		t.Fatalf("InjectTouchInput (size %d): %v", unsafe.Sizeof(c), err)
	}
}

func finger(t *testing.T, x, y int32, hold time.Duration, dy int32) {
	t.Helper()
	inject(t, x, y, 0x10000|0x2|0x4)
	steps := int(hold / (15 * time.Millisecond))
	for i := 1; i <= steps; i++ {
		time.Sleep(15 * time.Millisecond)
		inject(t, x, y+dy*int32(i)/int32(steps), 0x20000|0x2|0x4)
	}
	inject(t, x, y+dy, 0x40000)
}

func TestTouchPanel(t *testing.T) {
	if os.Getenv("REPEATER_PANEL_TEST") == "" {
		t.Skip("needs a desktop")
	}
	runtime.LockOSThread()
	realPixels()
	dir, err := os.MkdirTemp("", "panel") // the browser may hold files a little longer than the test
	if err != nil {
		t.Fatal(err)
	}
	pfs, _ := fs.Sub(protoFiles, "proto")
	sch, err := loadSchema(pfs)
	if err != nil {
		t.Fatal(err)
	}
	cfg, _ := openConfig(dir)
	lay, _ := openLayout(dir)
	link := newGameLink(sch, cfg)
	link.wantDemo = true
	ln, err := net.Listen("tcp4", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	web, _ := fs.Sub(webFiles, "web")
	srv := newServer(link, cfg, lay, sch.describe("TelemetryStreamResponse"), web, ln.Addr().(*net.TCPAddr).Port)
	ctx, stop := context.WithCancel(context.Background())
	defer stop()
	go link.run(ctx)
	var mu sync.Mutex
	var presses []string
	go http.Serve(ln, http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path == "/api/press" {
			b, _ := io.ReadAll(r.Body)
			mu.Lock()
			presses = append(presses, string(b))
			mu.Unlock()
			r.Body = io.NopCloser(strings.NewReader(string(b)))
		}
		srv.ServeHTTP(w, r)
	}))
	pressed := func() []string {
		time.Sleep(700 * time.Millisecond)
		mu.Lock()
		defer mu.Unlock()
		p := presses
		presses = nil
		return p
	}
	os.Setenv(panelScreenEnv, "main") // no second screen here
	began := time.Now()
	if err := srv.panel.open(); err != nil {
		shot(t, "failed")
		b, _ := os.ReadFile(filepath.Join(dir, "panel.log"))
		t.Logf("panel.log\n%s", b)
		t.Fatal(err)
	}
	defer srv.panel.close()
	find := func(class string) uintptr {
		h, _, _ := tFind.Call(uintptr(unsafe.Pointer(syscall.StringToUTF16Ptr(class))), 0)
		return h
	}
	window, guard := find("RepeaterPanel"), find("RepeaterTouch")
	screen, _ := longScreen()
	t.Logf("open after %v; screen %v panel %v guard %v", time.Since(began), screen, windowRect(window), windowRect(guard))
	if windowRect(window) != screen || windowRect(guard) != screen {
		t.Error("the panel does not fill the screen")
	}
	time.Sleep(6 * time.Second)

	log := filepath.Join(dir, "game.txt")
	game := exec.Command(os.Args[0])
	game.Env = append(os.Environ(), "REPEATER_FAKE_GAME="+log)
	if err := game.Start(); err != nil {
		t.Fatal(err)
	}
	defer game.Process.Kill()
	time.Sleep(2 * time.Second)
	front, _, _ := pGetForeground.Call()
	read := func() string { b, _ := os.ReadFile(log); return string(b) }
	if front == window || front == guard || !strings.Contains(read(), "active 1") {
		t.Fatalf("the stand-in game is not in front: %q", read())
	}
	base := strings.Count(read(), "lost keyboard")
	check := func(what string) {
		t.Helper()
		time.Sleep(200 * time.Millisecond)
		now, _, _ := pGetForeground.Call()
		if n := strings.Count(read(), "lost keyboard"); now != front || n != base {
			t.Errorf("%s took the focus from the game (lost %d times)", what, n-base)
		} else {
			t.Logf("%s: the game kept the focus", what)
		}
	}
	time.Sleep(11 * time.Second) // panel.log shows the speed behind a busy game
	shot(t, "open")
	if ok, _, err := tInitTouch.Call(5, 1); ok == 0 {
		t.Fatal("InitializeTouchInjection:", err)
	}
	// the second key of the first row, on every screen shape: ask the page through its geometry on this 4:3 screen
	kx, ky := keyAt(screen)
	var before, after [2]int32
	tSetCursor.Call(uintptr(100), uintptr(100))
	tGetCursor.Call(uintptr(unsafe.Pointer(&before)))
	finger(t, kx, ky, 90*time.Millisecond, 0)
	check("a tap")
	p := pressed()
	t.Log("presses:", p)
	if len(p) != 1 {
		t.Errorf("a tap made %d presses, want 1", len(p))
	}
	tGetCursor.Call(uintptr(unsafe.Pointer(&after)))
	t.Logf("mouse pointer before %v after %v", before, after)
	if before != after {
		t.Error("a tap moved the mouse pointer")
	}
	finger(t, kx, ky, 1500*time.Millisecond, 0)
	check("a long press")
	if p := pressed(); len(p) != 1 {
		t.Errorf("a long press made %d presses, want 1: %v", len(p), p)
	}
	for i := 0; i < 10; i++ {
		finger(t, kx, ky, 45*time.Millisecond, 0)
		time.Sleep(60 * time.Millisecond)
	}
	check("ten quick taps")
	if p := pressed(); len(p) != 10 {
		t.Errorf("ten taps made %d presses", len(p))
	}
	tKeybd.Call('W', 0, 0, 0)
	tKeybd.Call('W', 0, 2, 0)
	time.Sleep(200 * time.Millisecond)
	if !strings.Contains(read(), "key 87") {
		t.Error("the game did not get the key after the touches")
	}
	time.Sleep(600 * time.Millisecond)
	for _, x := range []int32{20, screen.R / 2, screen.R - 20} {
		at := uintptr(uint32(x)) | uintptr(screen.B-10)<<32
		if top, _, _ := tFromPoint.Call(at); top != guard {
			t.Errorf("something covers the panel at the bottom, x %d", x)
		}
	}
	shot(t, "touched")

	behind, _ := os.ReadFile(filepath.Join(dir, "panel.log"))
	t.Logf("panel.log\n%s", behind)
	slow := 0
	for _, l := range strings.Split(string(behind), "\n") {
		if i := strings.Index(l, " pictures a second"); i > 13 && strings.Contains(l, "in front: FakeGame") {
			if n, _ := strconv.Atoi(l[13:i]); n < 25 {
				slow++
			}
		}
	}
	if slow > 0 || !strings.Contains(string(behind), "in front: FakeGame") {
		t.Error("the panel slowed down behind a busy game")
	}
	srv.panel.close()
	if find("RepeaterPanel") != 0 || find("RepeaterTouch") != 0 {
		t.Error("the panel did not close")
	}
	if err := srv.panel.open(); err != nil {
		t.Error("the panel did not open again:", err)
	}
	srv.panel.close()
}

// keyAt gives the middle of a key, from the sizes in cockpit.css for this shape of screen.
func keyAt(s rect) (int32, int32) {
	if v := strings.Split(os.Getenv("REPEATER_PANEL_KEY"), ","); len(v) == 2 {
		x, _ := strconv.ParseFloat(v[0], 64)
		y, _ := strconv.ParseFloat(v[1], 64)
		return s.L + int32(x*float64(s.w())), s.T + int32(y*float64(s.h()))
	}
	return s.L + s.w()*755/1000, s.T + s.h()*423/1000
}

func shot(t *testing.T, name string) {
	d := os.Getenv("REPEATER_PANEL_SHOTS")
	if d == "" {
		return
	}
	cmd := exec.Command("powershell", "-NoProfile", "-Command", `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; $b=[System.Windows.Forms.Screen]::PrimaryScreen.Bounds; $i=New-Object System.Drawing.Bitmap $b.Width,$b.Height; [System.Drawing.Graphics]::FromImage($i).CopyFromScreen(0,0,0,0,$i.Size); $i.Save($env:SHOT,[System.Drawing.Imaging.ImageFormat]::Jpeg)`)
	cmd.Env = append(os.Environ(), "SHOT="+filepath.Join(d, name+".jpg"))
	out, err := cmd.CombinedOutput()
	if err != nil || len(out) > 0 {
		t.Log(err, string(out))
	}
}
