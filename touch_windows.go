package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"
)

var (
	user32   = syscall.NewLazyDLL("user32.dll")
	kernel32 = syscall.NewLazyDLL("kernel32.dll")
	gdi32    = syscall.NewLazyDLL("gdi32.dll")

	pSetThreadDpi     = user32.NewProc("SetThreadDpiAwarenessContext")
	pEnumMonitors     = user32.NewProc("EnumDisplayMonitors")
	pGetMonitorInfo   = user32.NewProc("GetMonitorInfoW")
	pEnumWindows      = user32.NewProc("EnumWindows")
	pGetClassName     = user32.NewProc("GetClassNameW")
	pGetWindowText    = user32.NewProc("GetWindowTextW")
	pIsWindow         = user32.NewProc("IsWindow")
	pIsWindowVisible  = user32.NewProc("IsWindowVisible")
	pIsIconic         = user32.NewProc("IsIconic")
	pGetWindow        = user32.NewProc("GetWindow")
	pGetWindowRect    = user32.NewProc("GetWindowRect")
	pSetWindowPos     = user32.NewProc("SetWindowPos")
	pShowWindow       = user32.NewProc("ShowWindow")
	pGetForeground    = user32.NewProc("GetForegroundWindow")
	pSetForeground    = user32.NewProc("SetForegroundWindow")
	pPostMessage      = user32.NewProc("PostMessageW")
	pPostQuit         = user32.NewProc("PostQuitMessage")
	pGetMessage       = user32.NewProc("GetMessageW")
	pDispatchMessage  = user32.NewProc("DispatchMessageW")
	pDefWindowProc    = user32.NewProc("DefWindowProcW")
	pRegisterClass    = user32.NewProc("RegisterClassExW")
	pCreateWindow     = user32.NewProc("CreateWindowExW")
	pDestroyWindow    = user32.NewProc("DestroyWindow")
	pSetLayered       = user32.NewProc("SetLayeredWindowAttributes")
	pSetTimer         = user32.NewProc("SetTimer")
	pLoadCursor       = user32.NewProc("LoadCursorW")
	pSetCapture       = user32.NewProc("SetCapture")
	pReleaseCapture   = user32.NewProc("ReleaseCapture")
	pGetStockObject   = gdi32.NewProc("GetStockObject")
	pGetModuleHandle  = kernel32.NewProc("GetModuleHandleW")
	pCreateJob        = kernel32.NewProc("CreateJobObjectW")
	pSetJobInfo       = kernel32.NewProc("SetInformationJobObject")
	pAssignProcessJob = kernel32.NewProc("AssignProcessToJobObject")
)

type rect struct{ L, T, R, B int32 }

func (r rect) w() int32 { return r.R - r.L }
func (r rect) h() int32 { return r.B - r.T }

type monitorInfo struct {
	size          uint32
	monitor, work rect
	flags         uint32
}

const panelTitle = "Repeater touch panel" // the page sets it; the window is found by it

type touchPanel struct {
	url, dir string
	hub      *touchHub
	mu       sync.Mutex // one opening at a time
	job      syscall.Handle
	browser  atomic.Uintptr
	shield   atomic.Uintptr
	screen   func() (rect, bool)
	paused   atomic.Bool // only the test uses it
}

func newTouchPanel(url, dir string, hub *touchHub) *touchPanel {
	return &touchPanel{url: url + "cockpit.html?panel=1", dir: dir, hub: hub, screen: longScreen}
}

// realPixels makes this thread see every screen in real pixels. The caller has locked the thread.
func realPixels() {
	if pSetThreadDpi.Find() == nil {
		pSetThreadDpi.Call(^uintptr(3)) // per monitor, version 2
	}
}

var (
	foundMonitors []monitorInfo // both lists are used under enumLock only
	foundWindows  []uintptr
	enumLock      sync.Mutex
	monitorProc   = syscall.NewCallback(func(m, dc, r, l uintptr) uintptr {
		i := monitorInfo{size: uint32(unsafe.Sizeof(monitorInfo{}))}
		if ok, _, _ := pGetMonitorInfo.Call(m, uintptr(unsafe.Pointer(&i))); ok != 0 {
			foundMonitors = append(foundMonitors, i)
		}
		return 1
	})
	windowProc = syscall.NewCallback(func(h, l uintptr) uintptr {
		foundWindows = append(foundWindows, h)
		return 1
	})
)

// longScreen finds a screen like the Xeneon Edge: at least three times as wide as high, and not the main one.
func longScreen() (rect, bool) {
	enumLock.Lock()
	defer enumLock.Unlock()
	foundMonitors = nil
	pEnumMonitors.Call(0, 0, monitorProc, 0)
	best, ok := rect{}, false
	for _, m := range foundMonitors {
		r := m.monitor
		if m.flags&1 == 0 && r.w() >= 3*r.h() && (!ok || r.h() < best.h()) {
			best, ok = r, true
		}
	}
	return best, ok
}

func browserWindow() uintptr {
	enumLock.Lock()
	defer enumLock.Unlock()
	foundWindows = nil
	pEnumWindows.Call(windowProc, 0)
	var b [256]uint16
	for _, h := range foundWindows {
		if v, _, _ := pIsWindowVisible.Call(h); v == 0 {
			continue
		}
		n, _, _ := pGetClassName.Call(h, uintptr(unsafe.Pointer(&b[0])), 256)
		if !strings.HasPrefix(syscall.UTF16ToString(b[:n]), "Chrome_WidgetWin") {
			continue
		}
		n, _, _ = pGetWindowText.Call(h, uintptr(unsafe.Pointer(&b[0])), 256)
		if strings.HasPrefix(syscall.UTF16ToString(b[:n]), panelTitle) {
			return h
		}
	}
	return 0
}

func findBrowser() string {
	for _, sub := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
		for _, env := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			if base := os.Getenv(env); base != "" {
				if p := filepath.Join(base, sub); fileExists(p) {
					return p
				}
			}
		}
	}
	return ""
}

func fileExists(p string) bool {
	st, err := os.Stat(p)
	return err == nil && !st.IsDir()
}

// tieToUs makes Windows close the browser when Repeater ends, however it ends.
func (p *touchPanel) tieToUs(pid int) {
	if p.job == 0 {
		j, _, _ := pCreateJob.Call(0, 0)
		if j == 0 {
			return
		}
		var info [144]byte                             // JOBOBJECT_EXTENDED_LIMIT_INFORMATION on 64 bit
		*(*uint32)(unsafe.Pointer(&info[16])) = 0x2000 // KILL_ON_JOB_CLOSE
		pSetJobInfo.Call(j, 9, uintptr(unsafe.Pointer(&info[0])), uintptr(len(info)))
		p.job = syscall.Handle(j)
	}
	const setQuotaAndTerminate = 0x0100 | 0x0001
	if h, err := syscall.OpenProcess(setQuotaAndTerminate, false, uint32(pid)); err == nil {
		pAssignProcessJob.Call(uintptr(p.job), uintptr(h))
		syscall.CloseHandle(h)
	}
}

func (p *touchPanel) open() error {
	p.mu.Lock()
	defer p.mu.Unlock()
	runtime.LockOSThread()
	defer runtime.UnlockOSThread()
	realPixels()
	screen, ok := p.screen()
	if !ok {
		return errNoLongScreen
	}
	if p.shield.Load() != 0 {
		return nil // already open
	}
	exe := findBrowser()
	if exe == "" {
		return errNoBrowser
	}
	before, _, _ := pGetForeground.Call()
	h := browserWindow()
	if h == 0 {
		cmd := exec.Command(exe, "--app="+p.url, "--user-data-dir="+filepath.Join(p.dir, "panel"),
			"--no-first-run", "--no-default-browser-check", "--disable-sync", "--disable-background-networking", "--disable-component-update", "--hide-crash-restore-bubble",
			"--autoplay-policy=no-user-gesture-required", // the alert sound; the page never sees a real click
			"--disable-features=CalculateNativeWinOcclusion", "--disable-backgrounding-occluded-windows", "--disable-renderer-backgrounding")
		if err := cmd.Start(); err != nil {
			return err
		}
		p.tieToUs(cmd.Process.Pid)
		go func() { _ = cmd.Wait() }()
		for end := time.Now().Add(20 * time.Second); h == 0 && time.Now().Before(end); time.Sleep(100 * time.Millisecond) {
			h = browserWindow()
		}
		if h == 0 {
			_ = cmd.Process.Kill()
			return errors.New("The browser window for the touch panel did not open")
		}
	}
	p.browser.Store(h)
	if !fillScreen(h, screen) {
		fmt.Println("The touch panel could not be made full screen. It works in its window.")
	}
	done := make(chan error)
	go p.guard(h, done)
	if err := <-done; err != nil {
		pPostMessage.Call(h, 0x0010, 0, 0) // WM_CLOSE: without the guard a touch would take the focus
		return err
	}
	if now, _, _ := pGetForeground.Call(); now == h && before != 0 && before != h {
		pSetForeground.Call(before)
	}
	return nil
}

func (p *touchPanel) close() {
	if h := p.browser.Load(); h != 0 {
		pPostMessage.Call(h, 0x0010, 0, 0)
	}
}

func windowRect(h uintptr) (r rect) {
	pGetWindowRect.Call(h, uintptr(unsafe.Pointer(&r)))
	return
}

// fillScreen moves the window to the screen and asks the browser for full screen, as F11 does.
func fillScreen(h uintptr, s rect) bool {
	const noZ, noActivate, show = 0x4, 0x10, 0x40
	fills := func() bool { return windowRect(h) == s }
	for try := 0; try < 4 && !fills(); try++ {
		if try == 0 {
			pShowWindow.Call(h, 4) // not maximised, not activated
			// Twice: a move to a screen with other scaling makes the browser resize itself.
			for i := 0; i < 2; i++ {
				pSetWindowPos.Call(h, 0, uintptr(s.L+20), uintptr(s.T+20), uintptr(s.w()-40), uintptr(s.h()-40), noZ|noActivate|show)
				time.Sleep(250 * time.Millisecond)
			}
		}
		pPostMessage.Call(h, 0x0100, 0x7A, 0x00570001) // F11 down and up, to this window only
		pPostMessage.Call(h, 0x0101, 0x7A, 0xC0570001)
		for i := 0; i < 20 && !fills(); i++ {
			time.Sleep(100 * time.Millisecond)
		}
	}
	return fills()
}

// ---------------------------------------------------------------- the see-through window on top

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

var (
	guards      sync.Map // window -> *touchPanel
	guardClass  = syscall.StringToUTF16Ptr("RepeaterTouch")
	guardOnce   sync.Once
	guardProc   = syscall.NewCallback(guardMessage)
	mouseIsDown bool // only the thread of the window uses it
)

func (p *touchPanel) guard(browser uintptr, ready chan<- error) {
	runtime.LockOSThread() // not unlocked: the thread ends with the window
	realPixels()
	inst, _, _ := pGetModuleHandle.Call(0)
	guardOnce.Do(func() {
		cursor, _, _ := pLoadCursor.Call(0, 32512)
		black, _, _ := pGetStockObject.Call(4)
		c := wndClass{proc: guardProc, instance: inst, cursor: cursor, background: black, name: guardClass}
		c.size = uint32(unsafe.Sizeof(c))
		pRegisterClass.Call(uintptr(unsafe.Pointer(&c)))
	})
	r := windowRect(browser)
	const topmost, tool, layered, noActivate, popup = 0x8, 0x80, 0x80000, 0x08000000, 0x80000000
	h, _, err := pCreateWindow.Call(topmost|tool|layered|noActivate, uintptr(unsafe.Pointer(guardClass)), uintptr(unsafe.Pointer(guardClass)),
		popup, uintptr(r.L), uintptr(r.T), uintptr(r.w()), uintptr(r.h()), 0, 0, inst, 0)
	if h == 0 {
		ready <- fmt.Errorf("The touch window could not be made: %w", err)
		return
	}
	guards.Store(h, p)
	pSetLayered.Call(h, 0, 1, 2) // 1 of 255: nobody sees it, but Windows gives it the touches
	p.shield.Store(h)
	p.follow(h)
	pSetTimer.Call(h, 1, 250, 0)
	ready <- nil
	var m message
	for {
		if n, _, _ := pGetMessage.Call(uintptr(unsafe.Pointer(&m)), 0, 0, 0); int32(n) <= 0 {
			break
		}
		pDispatchMessage.Call(uintptr(unsafe.Pointer(&m)))
	}
	guards.Delete(h)
	p.browser.Store(0)
	p.shield.Store(0)
}

// follow keeps the window exactly on top of the browser, and ends it with the browser.
func (p *touchPanel) follow(h uintptr) {
	if p.paused.Load() {
		return
	}
	b := p.browser.Load()
	if ok, _, _ := pIsWindow.Call(b); ok == 0 {
		pDestroyWindow.Call(h)
		return
	}
	if min, _, _ := pIsIconic.Call(b); min != 0 {
		pShowWindow.Call(h, 0)
		return
	}
	const noSize, noMove, noActivate, show, noOwnerZ = 0x1, 0x2, 0x10, 0x40, 0x200
	r := windowRect(b)
	above, _, _ := pGetWindow.Call(b, 3)
	vis, _, _ := pIsWindowVisible.Call(h)
	if above == h && vis != 0 && windowRect(h) == r && !underTaskbar(h, r) {
		return
	}
	pSetWindowPos.Call(h, ^uintptr(0), uintptr(r.L), uintptr(r.T), uintptr(r.w()), uintptr(r.h()), noActivate|show|noOwnerZ)
	pSetWindowPos.Call(b, h, 0, 0, 0, 0, noSize|noMove|noActivate|noOwnerZ)
}

// underTaskbar tells whether a taskbar has come up over the panel. Windows hides it only for a full
// screen window that has the focus, and this one never has it.
func underTaskbar(h uintptr, r rect) bool {
	var b [64]uint16
	for i := 0; i < 500; i++ {
		h, _, _ = pGetWindow.Call(h, 3) // the next one above
		if h == 0 {
			return false
		}
		n, _, _ := pGetClassName.Call(h, uintptr(unsafe.Pointer(&b[0])), 64)
		if c := syscall.UTF16ToString(b[:n]); c != "Shell_TrayWnd" && c != "Shell_SecondaryTrayWnd" {
			continue
		}
		vis, _, _ := pIsWindowVisible.Call(h)
		if t := windowRect(h); vis != 0 && t.L < r.R && t.R > r.L && t.T < r.B && t.B > r.T {
			return true
		}
	}
	return false
}

func guardMessage(h, msg, w, l uintptr) uintptr {
	v, _ := guards.Load(h)
	p, _ := v.(*touchPanel)
	if p == nil {
		r, _, _ := pDefWindowProc.Call(h, msg, w, l)
		return r
	}
	at := func(kind string, id uint32, screen bool) {
		x, y := float64(int16(l)), float64(int16(l>>16))
		r := windowRect(h)
		if screen {
			x, y = x-float64(r.L), y-float64(r.T)
		}
		if r.w() > 0 && r.h() > 0 {
			p.hub.send(touch{kind, id, x / float64(r.w()), y / float64(r.h())})
		}
	}
	switch msg {
	case 0x0021, 0x024B: // WM_MOUSEACTIVATE, WM_POINTERACTIVATE
		return 3 // never activate, but keep the event
	case 0x02CC: // WM_TABLET_QUERYSYSTEMGESTURESTATUS: no right click on a long press, no flicks
		return 0x1 | 0x8 | 0x10000
	case 0x0246: // pointer down. Handled here, so Windows makes no mouse click of it and leaves the pointer alone.
		at("down", uint32(w&0xFFFF), true)
		return 0
	case 0x0245: // pointer moved
		if w>>16&0x4 != 0 {
			at("move", uint32(w&0xFFFF), true)
		}
		return 0
	case 0x0247: // pointer up
		if w>>16&0x8000 != 0 {
			at("cancel", uint32(w&0xFFFF), true)
		} else {
			at("up", uint32(w&0xFFFF), true)
		}
		return 0
	case 0x024C: // pointer capture lost
		at("cancel", uint32(w&0xFFFF), true)
		return 0
	case 0x0201, 0x0203: // the mouse works too. Its number cannot be the number of a finger.
		mouseIsDown = true
		pSetCapture.Call(h)
		at("down", 1<<16, false)
		return 0
	case 0x0200:
		if mouseIsDown {
			at("move", 1<<16, false)
		}
		return 0
	case 0x0202:
		if mouseIsDown {
			mouseIsDown = false
			pReleaseCapture.Call()
			at("up", 1<<16, false)
		}
		return 0
	case 0x0113: // timer
		p.follow(h)
		return 0
	case 0x0010: // nobody closes it but us
		return 0
	case 0x0002:
		pPostQuit.Call(0)
		return 0
	}
	r, _, _ := pDefWindowProc.Call(h, msg, w, l)
	return r
}
