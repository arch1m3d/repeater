package main

// The touch panel: the cockpit view in a window that never takes the focus from the game.
//
// Windows activates every browser window that is touched, and the game then loses the keyboard or
// minimises. So the browser only draws. A see-through window of our own lies on top of it, tells
// Windows never to activate it, and hands each touch to the page through /api/touch.

import (
	"encoding/json"
	"errors"
	"net/http"
	"sync"
	"time"
)

var (
	errNoLongScreen = errors.New("No long touch screen was found")
	errNoBrowser    = errors.New("Microsoft Edge or Google Chrome is needed for the touch panel")
	errPanelSystem  = errors.New("The touch panel needs Windows")
)

// touch is one touch event. X and Y are fractions of the window, so scaling does not matter.
type touch struct {
	Kind string  `json:"k"` // down, move, up, cancel
	ID   uint32  `json:"id"`
	X    float64 `json:"x"`
	Y    float64 `json:"y"`
}

type touchHub struct {
	mu   sync.Mutex
	subs map[chan touch]bool
}

// send never blocks: it runs on the thread of the window.
func (h *touchHub) send(t touch) {
	h.mu.Lock()
	defer h.mu.Unlock()
	for c := range h.subs {
		if t.Kind == "move" && len(c) > cap(c)/2 {
			continue // keep room for the events that matter
		}
		select {
		case c <- t:
		default:
		}
	}
}

func (h *touchHub) listen() (chan touch, func()) {
	c := make(chan touch, 128)
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.subs == nil {
		h.subs = map[chan touch]bool{}
	}
	h.subs[c] = true
	return c, func() { h.mu.Lock(); delete(h.subs, c); h.mu.Unlock() }
}

func (h *touchHub) listeners() int {
	h.mu.Lock()
	defer h.mu.Unlock()
	return len(h.subs)
}

func (s *server) touches(w http.ResponseWriter, r *http.Request) {
	c, stop := s.touch.listen()
	defer stop()
	rc := http.NewResponseController(w)
	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-store")
	ping := time.NewTicker(10 * time.Second)
	defer ping.Stop()
	out := []byte(": ready\n\n")
	for {
		_ = rc.SetWriteDeadline(time.Now().Add(15 * time.Second))
		if _, err := w.Write(out); err != nil || rc.Flush() != nil {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case t := <-c:
			b, _ := json.Marshal(t)
			out = append(append([]byte("data: "), b...), '\n', '\n')
		case <-ping.C:
			out = []byte(": still here\n\n")
		}
	}
}

func (s *server) panelSwitch(w http.ResponseWriter, r *http.Request) {
	var in struct{ On bool }
	if !readBody(w, r, &in, 1<<10) {
		return
	}
	if !in.On {
		s.panel.close()
		reply(w, nil)
		return
	}
	if err := s.panel.open(); err != nil {
		fail(w, http.StatusConflict, err.Error())
		return
	}
	reply(w, nil)
}
