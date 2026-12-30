package main

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

// ---------------------------------------------------------------- the side of the server: start and stop the panel

const panelEnv, panelDirEnv, panelScreenEnv = "REPEATER_PANEL_URL", "REPEATER_PANEL_DIR", "REPEATER_PANEL_SCREEN"

type touchPanel struct {
	url, dir string
	mu       sync.Mutex
	stdin    io.Closer
	ended    chan struct{}
}

func newTouchPanel(url, dir string) *touchPanel {
	return &touchPanel{url: url + "cockpit.html?panel=1", dir: dir}
}

func (p *touchPanel) open() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.ended != nil {
		select {
		case <-p.ended:
		default:
			return nil // already open
		}
	}
	exe, err := os.Executable()
	if err != nil {
		return err
	}
	cmd := exec.Command(exe)
	cmd.Env = append(os.Environ(), panelEnv+"="+p.url, panelDirEnv+"="+p.dir, "WEBVIEW2_DEFAULT_BACKGROUND_COLOR=0xFF000000")
	cmd.SysProcAttr = &syscall.SysProcAttr{CreationFlags: 0x08000000} // no console window
	in, err := cmd.StdinPipe()                                        // the panel ends when this closes, so also when Repeater dies
	if err != nil {
		return err
	}
	out, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	first, ended := make(chan string, 1), make(chan struct{})
	go func() {
		line, _ := bufio.NewReader(out).ReadString('\n')
		first <- strings.TrimSpace(line)
		_, _ = io.Copy(io.Discard, out)
		_ = cmd.Wait()
		close(ended)
	}()
	select {
	case line := <-first:
		if line == "ready" {
			p.stdin, p.ended = in, ended
			return nil
		}
		_ = in.Close()
		if line == "" {
			line = "The touch panel stopped. See panel.log in " + p.dir
		}
		return errors.New(line)
	case <-time.After(30 * time.Second):
		_ = cmd.Process.Kill()
		return errors.New("The touch panel did not start in time. See panel.log in " + p.dir)
	}
}

func (p *touchPanel) close() {
	p.mu.Lock()
	defer p.mu.Unlock()
	if p.stdin != nil {
		_ = p.stdin.Close()
		p.stdin = nil
		select {
		case <-p.ended:
		case <-time.After(5 * time.Second):
		}
	}
}

// ---------------------------------------------------------------- Windows

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")
	ole32    = syscall.NewLazyDLL("ole32.dll")

	pSetProcessDpi   = user32.NewProc("SetProcessDpiAwarenessContext")
	pEnumMonitors    = user32.NewProc("EnumDisplayMonitors")
	pGetMonitorInfo  = user32.NewProc("GetMonitorInfoW")
	pGetClassName    = user32.NewProc("GetClassNameW")
	pIsWindow        = user32.NewProc("IsWindow")
	pIsWindowVisible = user32.NewProc("IsWindowVisible")
	pGetWindow       = user32.NewProc("GetWindow")
	pGetWindowRect   = user32.NewProc("GetWindowRect")
	pSetWindowPos    = user32.NewProc("SetWindowPos")
	pShowWindow      = user32.NewProc("ShowWindow")
	pGetForeground   = user32.NewProc("GetForegroundWindow")
	pPostMessage     = user32.NewProc("PostMessageW")
	pPostQuit        = user32.NewProc("PostQuitMessage")
	pGetMessage      = user32.NewProc("GetMessageW")
	pDispatchMessage = user32.NewProc("DispatchMessageW")
	pDefWindowProc   = user32.NewProc("DefWindowProcW")
	pRegisterClass   = user32.NewProc("RegisterClassExW")
	pCreateWindow    = user32.NewProc("CreateWindowExW")
	pDestroyWindow   = user32.NewProc("DestroyWindow")
	pSetLayered      = user32.NewProc("SetLayeredWindowAttributes")
	pSetTimer        = user32.NewProc("SetTimer")
	pLoadCursor      = user32.NewProc("LoadCursorW")
	pSetCapture      = user32.NewProc("SetCapture")
	pReleaseCapture  = user32.NewProc("ReleaseCapture")
	pGetStockObject  = gdi32.NewProc("GetStockObject")
	pGetModuleHandle = kernel32.NewProc("GetModuleHandleW")
	pCreateJob       = kernel32.NewProc("CreateJobObjectW")
	pSetJobInfo      = kernel32.NewProc("SetInformationJobObject")
	pAssignJob       = kernel32.NewProc("AssignProcessToJobObject")
	pSetProcessInfo  = kernel32.NewProc("SetProcessInformation")
	pCoInitialize    = ole32.NewProc("CoInitializeEx")
	pCoTaskMemAlloc  = ole32.NewProc("CoTaskMemAlloc")
	pCoTaskMemFree   = ole32.NewProc("CoTaskMemFree")
)

type rect struct{ L, T, R, B int32 }

func (r rect) w() int32 { return r.R - r.L }
func (r rect) h() int32 { return r.B - r.T }

type monitorInfo struct {
	size          uint32
	monitor, work rect
	flags         uint32
}

type wndClass struct {
	size, style                        uint32
	proc                               uintptr
	clsExtra, wndExtra                 int32
	instance, icon, cursor, background uintptr
	menu, name                         *uint16
	iconSmall                          uintptr
}

type message struct {
	hwnd    uintptr
	message uint32
	w, l    uintptr
	time    uint32
	x, y    int32
	_       uint32
}

func windowRect(h uintptr) (r rect) {
	pGetWindowRect.Call(h, uintptr(unsafe.Pointer(&r)))
	return
}

// realPixels makes this program see every screen in real pixels.
func realPixels() {
	if pSetProcessDpi.Find() == nil {
		pSetProcessDpi.Call(^uintptr(3)) // per monitor, version 2
	}
}

func messageLoop() {
	var m message
	for {
		if n, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(n) <= 0 {
			return
		}
		pDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
}

func makeWindow(name string, proc uintptr, ex uintptr, r rect) (uintptr, error) {
	n := syscall.StringToUTF16Ptr(name)
	inst, _, _ := pGetModuleHandle.Call(0)
	cursor, _, _ := pLoadCursor.Call(0, 32512)
	black, _, _ := pGetStockObject.Call(4)
	c := wndClass{proc: proc, instance: inst, cursor: cursor, background: black, name: n}
	c.size = uint32(unsafe.Sizeof(c))
	pRegisterClass.Call(uintptr(unsafe.Pointer(&c)))
	const topmost, tool, noActivate, popup, clipChildren = 0x8, 0x80, 0x08000000, 0x80000000, 0x02000000
	h, _, err := pCreateWindow.Call(topmost|tool|noActivate|ex, uintptr(unsafe.Pointer(n)), uintptr(unsafe.Pointer(n)), popup|clipChildren,
		uintptr(r.L), uintptr(r.T), uintptr(r.w()), uintptr(r.h()), 0, 0, inst, 0)
	if h == 0 {
		return 0, err
	}
	return h, nil
}

// longScreen finds a screen like the Xeneon Edge: at least three times as wide as high, and not the main one.
func longScreen() (rect, bool) {
	var all []monitorInfo
	pEnumMonitors.Call(0, 0, syscall.NewCallback(func(m, dc, r, l uintptr) uintptr {
		i := monitorInfo{size: uint32(unsafe.Sizeof(monitorInfo{}))}
		if ok, _, _ := pGetMonitorInfo.Call(m, uintptr(unsafe.Pointer(&i))); ok != 0 {
			all = append(all, i)
		}
		return 1
	}), 0)
	best, ok := rect{}, false
	for _, m := range all {
		r, main := m.monitor, m.flags&1 != 0
		plog("screen %v, main %v", r, main)
		if main && os.Getenv(panelScreenEnv) == "main" {
			return r, true
		}
		if !main && r.w() >= 3*r.h() && (!ok || r.h() < best.h()) {
			best, ok = r, true
		}
	}
	return best, ok
}

// ---------------------------------------------------------------- the panel program

var (
	panelLog     *os.File
	panelLogSize atomic.Int64
	panelLogLock sync.Mutex
)

// plog writes to panel.log. It holds nothing about the player: only sizes, speeds and errors.
func plog(f string, a ...any) {
	panelLogLock.Lock()
	defer panelLogLock.Unlock()
	if panelLog != nil && panelLogSize.Load() < 1<<20 {
		n, _ := fmt.Fprintf(panelLog, time.Now().Format("15:04:05.000 ")+f+"\n", a...)
		panelLogSize.Add(int64(n))
	}
}

const wmPost, wmAgain = 0x8000 + 1, 0x8000 + 2 // our own messages: touches wait for the page; make the web view again

var panel struct {
	url           string
	window, guard uintptr
	view, control uintptr // ICoreWebView2, ICoreWebView2Controller
	screen        rect
	lock          sync.Mutex
	queue         []string
	downs         atomic.Int64
	ready         sync.Once
	again         func() uintptr
	tries         int
}

// panelProgram runs the panel if this program was started for that.
func panelProgram() bool {
	panel.url = os.Getenv(panelEnv)
	if panel.url == "" {
		return false
	}
	runtime.LockOSThread()
	dir := os.Getenv(panelDirEnv)
	panelLog, _ = os.Create(filepath.Join(dir, "panel.log"))
	plog("Repeater %s", version)
	_ = os.RemoveAll(filepath.Join(dir, "panel")) // the browser profile that 1.2.1 made
	stop := func(err error) bool { plog("stopped: %v", err); fmt.Println(err); return true }
	realPixels()
	keepSpeed()
	var ok bool
	if panel.screen, ok = longScreen(); !ok {
		return stop(errors.New("No long touch screen was found"))
	}
	dll := webViewDLL()
	if dll == "" {
		return stop(errors.New("The WebView2 part of Windows is missing"))
	}
	plog("web view %s", dll)
	pCoInitialize.Call(0, 2)
	var err error
	if panel.window, err = makeWindow("RepeaterPanel", syscall.NewCallback(panelMessage), 0, panel.screen); err != nil {
		return stop(err)
	}
	pSetWindowPos.Call(panel.window, ^uintptr(0), uintptr(panel.screen.L), uintptr(panel.screen.T), uintptr(panel.screen.w()), uintptr(panel.screen.h()), 0x10|0x40)
	go func() { _, _ = io.Copy(io.Discard, os.Stdin); pPostMessage.Call(panel.window, 0x0010, 0, 0) }()
	if err := startWebView(dll, filepath.Join(dir, "webview")); err != nil {
		return stop(err)
	}
	messageLoop()
	plog("closed")
	return true
}

// keepSpeed puts the panel and its web view a step above the usual priority, and ties them together. They
// need little, but a game uses every core, and Windows slows programs down that are not in front.
func keepSpeed() {
	j, _, _ := pCreateJob.Call(0, 0)
	var info [144]byte                                    // JOBOBJECT_EXTENDED_LIMIT_INFORMATION on 64 bit
	*(*uint32)(unsafe.Pointer(&info[16])) = 0x2000 | 0x20 // end all with us; one priority for all
	*(*uint32)(unsafe.Pointer(&info[56])) = 0x8000        // above normal
	if ok, _, err := pSetJobInfo.Call(j, 9, uintptr(unsafe.Pointer(&info[0])), uintptr(len(info))); ok == 0 {
		plog("job limits: %v", err)
	}
	if ok, _, err := pAssignJob.Call(j, ^uintptr(0)); ok == 0 {
		plog("job: %v", err)
	}
	state := [3]uint32{1, 1 | 4, 0} // never save power on us
	if pSetProcessInfo.Find() == nil {
		pSetProcessInfo.Call(^uintptr(0), 4, uintptr(unsafe.Pointer(&state[0])), 12)
	}
}

func panelMessage(h, msg, w, l uintptr) uintptr {
	switch msg {
	case 0x0021: // WM_MOUSEACTIVATE
		return 3
	case wmPost:
		panel.lock.Lock()
		q := panel.queue
		panel.queue = nil
		panel.lock.Unlock()
		if panel.view != 0 {
			for _, s := range q {
				comCall(panel.view, 32, uintptr(unsafe.Pointer(syscall.StringToUTF16Ptr(s)))) // PostWebMessageAsJson
			}
		}
		return 0
	case wmAgain:
		panel.again()
		return 0
	case 0x0010: // close
		if panel.guard != 0 {
			pPostMessage.Call(panel.guard, 0x0010, 0, 0)
		}
		if panel.control != 0 {
			comCall(panel.control, 24)
			panel.control, panel.view = 0, 0
		}
		pDestroyWindow.Call(h)
		return 0
	case 0x0002:
		pPostQuit.Call(0)
		return 0
	}
	r, _, _ := pDefWindowProc.Call(h, msg, w, l)
	return r
}

// ---------------------------------------------------------------- the see-through window that takes the touches

// It has a thread of its own, so that a busy page cannot hold up Windows.
func startGuard() {
	runtime.LockOSThread() // not unlocked: the thread ends with the window
	const layered = 0x80000
	h, err := makeWindow("RepeaterTouch", syscall.NewCallback(guardMessage), layered, panel.screen)
	if err != nil {
		plog("touch window: %v", err)
		os.Exit(1)
	}
	pSetLayered.Call(h, 0, 1, 2) // 1 of 255: nobody sees it, but Windows gives it the touches
	panel.guard = h
	follow(h)
	pSetTimer.Call(h, 1, 250, 0)
	messageLoop()
}

// follow keeps it exactly on top of the panel, and both above the taskbar.
func follow(h uintptr) {
	b := panel.window
	if ok, _, _ := pIsWindow.Call(b); ok == 0 {
		return
	}
	const noSize, noMove, noActivate, show, noOwnerZ, noWait = 0x1, 0x2, 0x10, 0x40, 0x200, 0x4000
	r := windowRect(b)
	above, _, _ := pGetWindow.Call(b, 3)
	vis, _, _ := pIsWindowVisible.Call(h)
	if vis != 0 && above == h && windowRect(h) == r && !underTaskbar(h, r) {
		return
	}
	pSetWindowPos.Call(h, ^uintptr(0), uintptr(r.L), uintptr(r.T), uintptr(r.w()), uintptr(r.h()), noActivate|show|noOwnerZ)
	pSetWindowPos.Call(b, h, 0, 0, 0, 0, noSize|noMove|noActivate|noOwnerZ|noWait)
}

func className(h uintptr) string {
	var b [64]uint16
	n, _, _ := pGetClassName.Call(h, uintptr(unsafe.Pointer(&b[0])), 64)
	return syscall.UTF16ToString(b[:n])
}

// underTaskbar tells whether a taskbar has come up over the panel. Windows hides it only for a full
// screen window that has the focus, and this one never has it.
func underTaskbar(h uintptr, r rect) bool {
	for i := 0; i < 500; i++ {
		h, _, _ = pGetWindow.Call(h, 3) // the next one above
		if h == 0 {
			return false
		}
		if c := className(h); c != "Shell_TrayWnd" && c != "Shell_SecondaryTrayWnd" {
			continue
		}
		vis, _, _ := pIsWindowVisible.Call(h)
		if t := windowRect(h); vis != 0 && t.L < r.R && t.R > r.L && t.T < r.B && t.B > r.T {
			return true
		}
	}
	return false
}

// touch hands one touch to the page. X and Y are fractions of the window, so scaling does not matter.
func touch(kind string, id uintptr, x, y float64) {
	if kind == "down" {
		panel.downs.Add(1)
	}
	s := fmt.Sprintf(`{"k":%q,"id":%d,"x":%.5f,"y":%.5f}`, kind, id, x, y)
	panel.lock.Lock()
	if kind != "move" || len(panel.queue) < 50 {
		panel.queue = append(panel.queue, s)
	}
	panel.lock.Unlock()
	pPostMessage.Call(panel.window, wmPost, 0, 0)
}

var mouseIsDown bool // only the thread of the window uses it

func guardMessage(h, msg, w, l uintptr) uintptr {
	at := func(kind string, id uintptr, screen bool) {
		x, y := float64(int16(l)), float64(int16(l>>16))
		r := windowRect(h)
		if screen {
			x, y = x-float64(r.L), y-float64(r.T)
		}
		if r.w() > 0 && r.h() > 0 {
			touch(kind, id, x/float64(r.w()), y/float64(r.h()))
		}
	}
	const mouse = 1 << 16 // no finger has this number
	switch msg {
	case 0x0021, 0x024B: // WM_MOUSEACTIVATE, WM_POINTERACTIVATE
		return 3 // never activate, but keep the event
	case 0x02CC: // WM_TABLET_QUERYSYSTEMGESTURESTATUS: no right click on a long press, no flicks
		return 0x1 | 0x8 | 0x10000
	case 0x0246: // pointer down. Handled here, so Windows makes no mouse click of it and leaves the pointer alone.
		at("down", w&0xFFFF, true)
		return 0
	case 0x0245: // pointer moved
		if w>>16&0x4 != 0 {
			at("move", w&0xFFFF, true)
		}
		return 0
	case 0x0247: // pointer up
		if w>>16&0x8000 != 0 {
			at("cancel", w&0xFFFF, true)
		} else {
			at("up", w&0xFFFF, true)
		}
		return 0
	case 0x024C: // pointer capture lost
		at("cancel", w&0xFFFF, true)
		return 0
	case 0x0201, 0x0203: // the mouse works too
		mouseIsDown = true
		pSetCapture.Call(h)
		at("down", mouse, false)
		return 0
	case 0x0200:
		if mouseIsDown {
			at("move", mouse, false)
		}
		return 0
	case 0x0202:
		if mouseIsDown {
			mouseIsDown = false
			pReleaseCapture.Call()
			at("up", mouse, false)
		}
		return 0
	case 0x0113: // timer
		follow(h)
		return 0
	case 0x0010:
		pDestroyWindow.Call(h)
		return 0
	case 0x0002:
		pPostQuit.Call(0)
		return 0
	}
	r, _, _ := pDefWindowProc.Call(h, msg, w, l)
	return r
}

// ---------------------------------------------------------------- the web view of Windows (WebView2), through COM

// webViewDLL finds the newest installed runtime. It is part of Windows 11 and comes with Edge on Windows 10.
func webViewDLL() string {
	best, bestV := "", []int(nil)
	arch := map[string]string{"amd64": "x64", "arm64": "arm64"}[runtime.GOARCH]
	for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
		base := os.Getenv(env)
		if base == "" {
			continue
		}
		app := filepath.Join(base, "Microsoft", "EdgeWebView", "Application")
		entries, _ := os.ReadDir(app)
		for _, e := range entries {
			var v []int
			for _, s := range strings.Split(e.Name(), ".") {
				n, err := strconv.Atoi(s)
				if err != nil {
					v = nil
					break
				}
				v = append(v, n)
			}
			f := filepath.Join(app, e.Name(), "EBWebView", arch, "EmbeddedBrowserWebView.dll")
			if len(v) != 4 || !newer(v, bestV) {
				continue
			}
			if st, err := os.Stat(f); err == nil && !st.IsDir() {
				best, bestV = f, v
			}
		}
	}
	return best
}

func newer(a, b []int) bool {
	for i := range a {
		if i >= len(b) || a[i] > b[i] {
			return true
		}
		if a[i] < b[i] {
			return false
		}
	}
	return false
}

// comCall calls method n of a COM object.
//
//go:uintptrescapes
func comCall(obj uintptr, n int, args ...uintptr) uintptr {
	table := *(*uintptr)(ptr(obj))
	f := *(*uintptr)(ptr(table + uintptr(n)*unsafe.Sizeof(uintptr(0))))
	r, _, _ := syscall.SyscallN(f, append([]uintptr{obj}, args...)...)
	return r
}

// ptr turns an address that Windows gave us into a pointer. It is never memory of Go.
func ptr(a uintptr) unsafe.Pointer { return *(*unsafe.Pointer)(unsafe.Pointer(&a)) }

type guid [16]byte

var (
	idUnknown     = guid{0, 0, 0, 0, 0, 0, 0, 0, 0xC0, 0, 0, 0, 0, 0, 0, 0x46}
	idOptions     = guid{0xA8, 0x08, 0xDE, 0x2F, 0x9A, 0x1E, 0x66, 0x47, 0x8C, 0x05, 0x95, 0xA9, 0xCE, 0xB9, 0xD1, 0xC5}
	idEnvironment = guid{0x89, 0x33, 0x8A, 0x4E, 0xD8, 0xC9, 0xD2, 0x4B, 0xB6, 0xB5, 0x12, 0x4F, 0xEE, 0x6C, 0xC1, 0x4D}
	idController  = guid{0xF3, 0x19, 0x48, 0x6C, 0xB7, 0xC9, 0x60, 0x42, 0x81, 0x27, 0xC9, 0xF5, 0xBD, 0xE7, 0xF6, 0x8C}
	idMessage     = guid{0x19, 0x3F, 0x21, 0x57, 0xE6, 0x00, 0xFA, 0x49, 0x8E, 0x07, 0x89, 0x8E, 0xA0, 0x1E, 0xCB, 0xD2}
	idFailed      = guid{0xA4, 0xAE, 0xE0, 0x79, 0x0B, 0x99, 0xD9, 0x42, 0xAA, 0x1D, 0x0F, 0xCC, 0x2E, 0x5B, 0xC7, 0xF1}
	keep          []any // our COM objects live as long as the program
)

type comObject struct{ table *[16]uintptr }

// ours makes a COM object. Windows only borrows it, so counting is not needed.
func ours(name string, own guid, methods ...uintptr) uintptr {
	o := &comObject{table: &[16]uintptr{}}
	copy(o.table[:], append([]uintptr{
		syscall.NewCallback(func(this, id, out uintptr) uintptr {
			if g := *(*guid)(ptr(id)); g != idUnknown && g != own {
				plog("%s was asked for %x", name, g)
				*(*uintptr)(ptr(out)) = 0
				return 0x80004002 // no such interface
			}
			*(*uintptr)(ptr(out)) = this
			return 0
		}),
		syscall.NewCallback(func(this uintptr) uintptr { return 2 }),
		syscall.NewCallback(func(this uintptr) uintptr { return 1 }),
	}, methods...))
	keep = append(keep, o)
	return uintptr(unsafe.Pointer(o))
}

// give copies a text into memory that Windows frees.
func give(out uintptr, s string) uintptr {
	u, _ := syscall.UTF16FromString(s)
	m, _, _ := pCoTaskMemAlloc.Call(uintptr(len(u) * 2))
	if m == 0 {
		return 0x8007000E
	}
	copy(unsafe.Slice((*uint16)(ptr(m)), len(u)), u)
	*(*uintptr)(ptr(out)) = m
	return 0
}

func take(m uintptr) string {
	if m == 0 {
		return ""
	}
	defer pCoTaskMemFree.Call(m)
	var u []uint16
	for p := m; ; p += 2 {
		c := *(*uint16)(ptr(p))
		if c == 0 {
			return syscall.UTF16ToString(u)
		}
		u = append(u, c)
	}
}

// The CPU draws the page. A game keeps the graphics card so busy that a page drawn there stands still.
const viewArgs = "--disable-gpu --disable-features=CalculateNativeWinOcclusion --disable-backgrounding-occluded-windows " +
	"--disable-renderer-backgrounding --disable-background-timer-throttling --autoplay-policy=no-user-gesture-required"

func startWebView(dll, folder string) error {
	create := syscall.NewLazyDLL(dll).NewProc("CreateWebViewEnvironmentWithOptionsInternal")
	if err := create.Find(); err != nil {
		return err
	}
	ok := syscall.NewCallback(func(this, v uintptr) uintptr { return 0 })
	options := ours("options", idOptions,
		syscall.NewCallback(func(this, out uintptr) uintptr { return give(out, viewArgs) }), ok,
		syscall.NewCallback(func(this, out uintptr) uintptr { return give(out, "") }), ok,
		syscall.NewCallback(func(this, out uintptr) uintptr { return give(out, "86.0.616.0") }), ok,
		syscall.NewCallback(func(this, out uintptr) uintptr { *(*int32)(ptr(out)) = 0; return 0 }), ok)
	fatal := func(what string, hr uintptr) uintptr {
		plog("%s: %#x", what, uint32(hr))
		fmt.Printf("The touch panel could not start (%s, %#x)\n", what, uint32(hr))
		os.Exit(1)
		return 0
	}
	message := ours("message", idMessage, syscall.NewCallback(func(this, sender, args uintptr) uintptr {
		var m uintptr
		if comCall(args, 4, uintptr(unsafe.Pointer(&m))) == 0 {
			fromPage(take(m))
		}
		return 0
	}))
	failed := ours("failed", idFailed, syscall.NewCallback(func(this, sender, args uintptr) uintptr {
		var kind int32
		comCall(args, 3, uintptr(unsafe.Pointer(&kind)))
		plog("the web view failed, kind %d", kind)
		switch kind {
		case 0: // all of it is gone
			pPostMessage.Call(panel.window, 0x0010, 0, 0)
		case 1, 2: // the page is gone or stuck
			comCall(sender, 31)
		}
		return 0
	}))
	control := ours("controller", idController, syscall.NewCallback(func(this, hr, c uintptr) uintptr {
		plog("controller: %#x", uint32(hr))
		if uint32(hr) == 0x800700AA && panel.tries < 30 { // the web view of the last panel is still closing
			panel.tries++
			time.AfterFunc(500*time.Millisecond, func() { pPostMessage.Call(panel.window, wmAgain, 0, 0) })
			return 0
		}
		if int32(hr) < 0 || c == 0 {
			return fatal("controller", hr)
		}
		comCall(c, 1)
		panel.control = c
		r := rect{0, 0, panel.screen.w(), panel.screen.h()}
		comCall(c, 6, uintptr(unsafe.Pointer(&r)))
		comCall(c, 4, 1)
		if hr := comCall(c, 25, uintptr(unsafe.Pointer(&panel.view))); int32(hr) < 0 || panel.view == 0 {
			return fatal("view", hr)
		}
		var token [2]int64
		comCall(panel.view, 34, message, uintptr(unsafe.Pointer(&token[0])))
		comCall(panel.view, 25, failed, uintptr(unsafe.Pointer(&token[1])))
		go startGuard() // never wait for it here: it needs this thread to move the window
		if hr := comCall(panel.view, 5, uintptr(unsafe.Pointer(syscall.StringToUTF16Ptr(panel.url)))); int32(hr) < 0 {
			return fatal("page", hr)
		}
		return 0
	}))
	environment := ours("environment", idEnvironment, syscall.NewCallback(func(this, hr, env uintptr) uintptr {
		plog("environment: %#x", uint32(hr))
		if int32(hr) < 0 || env == 0 {
			return fatal("environment", hr)
		}
		comCall(env, 1)
		panel.again = func() uintptr { return comCall(env, 3, panel.window, control) }
		if hr := panel.again(); int32(hr) < 0 {
			return fatal("window", hr)
		}
		return 0
	}))
	plog("starting")
	hr, _, _ := create.Call(1, 0, uintptr(unsafe.Pointer(syscall.StringToUTF16Ptr(folder))), options, environment)
	plog("started: %#x", uint32(hr))
	if int32(hr) < 0 {
		return fmt.Errorf("The touch panel could not start (%#x)", uint32(hr))
	}
	return nil
}

// fromPage gets a line from the page every five seconds: how fast it draws, how often the game sends data, and how many touches arrived.
func fromPage(s string) {
	panel.ready.Do(func() { fmt.Println("ready") })
	var m struct{ Fps, Data, Game, Touches, Slowest float64 }
	if json.Unmarshal([]byte(s), &m) == nil {
		f, _, _ := pGetForeground.Call()
		plog("%.0f pictures a second, longest gap %.0f ms, %.0f times data a second, the game at %.0f fps, touches %.0f of %d, in front: %s", m.Fps, m.Slowest, m.Data, m.Game, m.Touches, panel.downs.Load(), className(f))
	}
}
