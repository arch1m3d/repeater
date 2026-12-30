package main

// The touch panel: the cockpit view in a window of our own that never takes the focus from the game.
//
// Windows activates a browser window that is touched, and the game then loses the keyboard. Browsers also
// slow down while a game runs. So on Windows the panel is a program of its own (this one, started a second
// time), with the web view that is part of Windows. See touch_windows.go.

import "net/http"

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
