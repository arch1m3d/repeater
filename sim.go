package main

// A simulated game: the same gRPC service on another port, with a five-minute flight.
// The demo and the tests go through the whole path, wire format included.

import (
	"context"
	"io"
	"math"
	"net"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

type fakeGame struct {
	sch        *schema
	addr       string
	passphrase string
	srv        *http.Server

	mu      sync.Mutex
	start   time.Time
	seq     uint64
	on      map[string]bool // switches a press can change
	gear    float64         // 0 up, 1 down
	gearTo  float64
	gearCut int // phase in which the player last moved the gear
	mode    string
	opMode  string
	modeAt  float64
	modeCut int
	last    map[string]time.Time
	presses []string
	shield  [4]float64
	hull    float64
	boost   float64
	peakG   float64
	speed   float64
	prevT   float64
	hold    map[string]time.Time
	freeze  bool
}

func startFakeGame(sch *schema, addr, passphrase string) (*fakeGame, error) {
	ln, err := net.Listen("tcp", addr)
	if err != nil {
		return nil, err
	}
	g := &fakeGame{
		sch: sch, addr: ln.Addr().String(), passphrase: passphrase, start: time.Now(),
		last: map[string]time.Time{}, hull: 1, boost: 1, shield: [4]float64{1, 1, 1, 1}, gear: 1, gearTo: 1,
		gearCut: -1, modeCut: -1, mode: "SCM", opMode: "FLIGHT",
		on: map[string]bool{
			"lights": false, "doors": true, "locked": false, "coupled": true, "esp": true, "gravcomp": true, "gsafe": true,
			"cruise": false, "limiter": false, "prox": true, "stab": true, "core": true, "wind": true, "surfaces": true,
			"hud": true, "amp": false, "engines": true, "weapons": true, "shields": true, "power": true,
			"gimbal": false, "stagger": true, "lines": true, "single": false, "lag": false, "fade": true, "magnify": false,
		},
	}
	p := new(http.Protocols)
	p.SetUnencryptedHTTP2(true)
	mux := http.NewServeMux()
	mux.HandleFunc("POST "+grpcService+"TelemetryStream", g.auth(g.streamFrames))
	mux.HandleFunc("POST "+grpcService+"ListTriggerableActions", g.auth(g.listActions))
	mux.HandleFunc("POST "+grpcService+"TriggerGameAction", g.auth(g.trigger))
	g.srv = &http.Server{Handler: mux, Protocols: p, ReadHeaderTimeout: 5 * time.Second}
	go func() { _ = g.srv.Serve(ln) }()
	return g, nil
}

func (g *fakeGame) auth(h func(http.ResponseWriter, *http.Request)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "application/grpc")
		g.mu.Lock()
		pass := g.passphrase
		g.mu.Unlock()
		if pass != "" && r.Header.Get("Authorization") != "Bearer "+pass {
			w.Header().Set("Grpc-Status", strconv.Itoa(codeUnauthenticated))
			w.Header().Set("Grpc-Message", "invalid passphrase")
			return
		}
		h(w, r)
	}
}

func finishGRPC(w http.ResponseWriter, code int, msg string) {
	w.Header().Set(http.TrailerPrefix+"Grpc-Status", strconv.Itoa(code))
	if msg != "" {
		w.Header().Set(http.TrailerPrefix+"Grpc-Message", msg)
	}
}

func (g *fakeGame) streamFrames(w http.ResponseWriter, r *http.Request) {
	g.mu.Lock()
	pass := g.passphrase
	g.mu.Unlock()
	_, _ = io.Copy(io.Discard, r.Body)
	rc := http.NewResponseController(w)
	t := time.NewTicker(50 * time.Millisecond)
	defer t.Stop()
	root := g.sch.msgs["TelemetryStreamResponse"]
	sentRev := 0
	prevSeat := ""
	for {
		g.mu.Lock()
		if g.passphrase != pass { // the player made a new one
			g.mu.Unlock()
			finishGRPC(w, codeUnauthenticated, "passphrase changed")
			return
		}
		f := g.frame(time.Since(g.start).Seconds(), &sentRev, &prevSeat)
		g.mu.Unlock()
		if _, err := w.Write(grpcFrame(g.sch.encode(root, f))); err != nil {
			return
		}
		if rc.Flush() != nil {
			return
		}
		select {
		case <-r.Context().Done():
			return
		case <-t.C:
		}
	}
}

func (g *fakeGame) listActions(w http.ResponseWriter, r *http.Request) {
	var list []any
	for _, a := range knownActions {
		list = append(list, map[string]any{"action_name": a.Name, "category": a.Category, "holdable": a.Holdable})
	}
	_, _ = w.Write(grpcFrame(g.sch.encode(g.sch.msgs["ListTriggerableActionsResponse"], map[string]any{"actions": list})))
	finishGRPC(w, 0, "")
}

func (g *fakeGame) trigger(w http.ResponseWriter, r *http.Request) {
	b, err := readGRPCFrame(r.Body)
	if err != nil {
		finishGRPC(w, 3, "bad request")
		return
	}
	in, err := g.sch.decode(g.sch.msgs["TriggerGameActionRequest"], b, "", nil)
	if err != nil {
		finishGRPC(w, 3, "bad request")
		return
	}
	name, _ := in["action_name"].(string)
	hold, _ := in["hold_ms"].(uint64)
	g.mu.Lock()
	status := g.act(name, hold)
	g.mu.Unlock()
	_, _ = w.Write(grpcFrame(g.sch.encode(g.sch.msgs["TriggerGameActionResponse"], map[string]any{"status": status, "message": ""})))
	finishGRPC(w, 0, "")
}

var demoSwitches = map[string]string{ // action stem -> switch
	"v_lights": "lights", "v_ifcs_gsafe": "gsafe", "v_ifcs_command": "surfaces", "v_ifcs_core": "core",
	"v_ifcs_gravity_compensation": "gravcomp", "v_ifcs_proximity_assist": "prox", "v_ifcs_speed_limiter": "limiter",
	"v_ifcs_stability": "stab", "v_ifcs_wind_compensation": "wind", "v_flight_advanced_hud": "hud",
	"v_power_set_shields": "shields", "v_power_set_thrusters": "engines", "v_power_set_weapons": "weapons", "v_power_set": "power",
	"v_light_amplification": "amp", "v_weapon_pip_fade": "fade", "v_weapon_pip_prec_line": "lines",
	"v_weapon_staggered_fire": "stagger", "v_weapon_ui_scale": "magnify",
}
var demoToggles = map[string]string{
	"v_lights": "lights", "v_ifcs_toggle_gforce_safety": "gsafe", "v_ifcs_toggle_esp": "esp", "v_ifcs_throttle_swap_mode": "cruise",
	"v_ifcs_vector_decoupling_toggle": "coupled", "v_power_toggle_shields": "shields", "v_power_toggle_thrusters": "engines",
	"v_power_toggle_weapons": "weapons", "v_power_toggle": "power", "v_toggle_all_doors": "doors", "v_toggle_all_doorlocks": "locked",
	"v_weapon_gimbals_state_toggle": "gimbal", "v_weapon_pip_combination_type_toggle": "single", "v_weapon_pip_toggle_lead_lag": "lag",
}

func (g *fakeGame) act(name string, hold uint64) string {
	var a *gameAction
	for i := range knownActions {
		if knownActions[i].Name == name {
			a = &knownActions[i]
		}
	}
	if a == nil {
		return "UNKNOWN_ACTION"
	}
	if hold > 0 && !a.Holdable {
		return "HOLD_NOT_ALLOWED"
	}
	if time.Since(g.last[name]) < 200*time.Millisecond {
		return "RATE_LIMITED"
	}
	ph := phaseAt(math.Mod(time.Since(g.start).Seconds(), demoLoop))
	if strings.HasPrefix(name, "v_") && name != "v_starmap" && !ph.seated {
		return "MAP_INACTIVE"
	}
	g.last[name] = time.Now()
	g.presses = append(g.presses, name)
	if k, ok := demoToggles[name]; ok {
		g.on[k] = !g.on[k]
		return "OK"
	}
	for _, end := range []string{"_toggle", "_on", "_off"} {
		if k, ok := demoSwitches[strings.TrimSuffix(name, end)]; ok && strings.HasSuffix(name, end) {
			g.on[k] = end == "_on" || end == "_toggle" && !g.on[k]
			return "OK"
		}
	}
	switch name {
	case "v_toggle_landing_system":
		g.gearTo, g.gearCut = 1-g.gearTo, ph.i
	case "v_deploy_landing_system":
		g.gearTo, g.gearCut = 1, ph.i
	case "v_retract_landing_system":
		g.gearTo, g.gearCut = 0, ph.i
	case "v_master_mode_cycle":
		g.setMode(map[string]string{"SCM": "NAVIGATION"}[g.mode], ph.i)
	case "v_master_mode_set_nav":
		g.setMode("NAVIGATION", ph.i)
	case "v_master_mode_set_scm":
		g.setMode("SCM", ph.i)
	case "v_ifcs_reset_gmeter_max":
		g.peakG = 0
	}
	return "OK"
}

func (g *fakeGame) setMode(m string, phase int) {
	if m == "" {
		m = "SCM"
	}
	g.mode, g.modeCut, g.modeAt = m, phase, time.Since(g.start).Seconds()
}

const demoLoop = 300.0

type demoPhase struct {
	i      int
	name   string
	from   float64
	seated bool
}

var demoPhases = []demoPhase{
	{0, "foot", 0, false}, {1, "startup", 15, true}, {2, "takeoff", 27, true}, {3, "climb", 40, true},
	{4, "align", 62, true}, {5, "quantum", 74, true}, {6, "arrive", 104, true}, {7, "combat", 114, true},
	{8, "calm", 186, true}, {9, "descend", 198, true}, {10, "land", 236, true}, {11, "foot2", 250, false},
	{12, "turret", 272, true}, {13, "eva", 290, false},
}

func phaseAt(t float64) demoPhase {
	p := demoPhases[0]
	for _, x := range demoPhases {
		if t >= x.from {
			p = x
		}
	}
	return p
}

func ramp(t, a, b float64) float64 { return math.Max(0, math.Min(1, (t-a)/(b-a))) }
func smooth(x float64) float64     { return x * x * (3 - 2*x) }
func osc(t, period, phase float64) float64 {
	return math.Sin(2 * math.Pi * (t/period + phase))
}

type obj = map[string]any

// frame builds what the game would send at time now. Call with mu held.
func (g *fakeGame) frame(now float64, sentRev *int, prevSeat *string) obj {
	if !g.freeze {
		g.seq++
	}
	t := math.Mod(now, demoLoop)
	dt := math.Max(0, math.Min(0.5, now-g.prevT))
	g.prevT = now
	ph := phaseAt(t)
	turret := ph.name == "turret"
	flying := ph.seated && !turret
	combat := ph.name == "combat"
	wall := time.Now().UnixMilli()

	seat := ""
	if turret {
		seat = "Remote Turret 1"
	} else if flying {
		seat = "Pilot Seat"
	}
	var events []any
	if *prevSeat != seat {
		if *prevSeat != "" {
			events = append(events, obj{"type": "ACTOR_LEAVE_SEAT"})
		}
		if seat != "" {
			events = append(events, obj{"type": "ACTOR_ENTER_SEAT"})
		}
		*prevSeat = seat
	}

	f := obj{
		"header": obj{"sequence": g.seq, "game_time_unix_ms": wall},
		"game":   g.gameFrame(now, wall),
		"actor":  g.actorFrame(t, now, wall, ph, seat, sentRev),
	}
	if len(events) > 0 {
		f["events"] = obj{"events": events}
	}
	if turret {
		f["turret"] = obj{"light_amplification": g.on["amp"]}
		f["weapons"] = g.weaponsFrame(t, false)
	}
	if !flying {
		g.speed = 0
		return f
	}

	// ---- flight
	power := g.on["power"] && t > 18
	target, alt, vsi := 0.0, 0.0, 0.0
	space := t >= 62 && t < 198
	switch ph.name {
	case "takeoff":
		target = 40 * smooth(ramp(t, 27, 36))
		alt = 300 * smooth(ramp(t, 28, 40))
		vsi = g.speed * .8 * math.Sin(math.Pi*ramp(t, 28, 40))
	case "climb":
		target = 60 + 760*smooth(ramp(t, 40, 54))
		alt = 300 + 61000*math.Pow(ramp(t, 40, 62), 2.2)
		vsi = g.speed * 0.82
	case "align":
		target = 820 - 700*smooth(ramp(t, 62, 68))
	case "quantum":
		target = 120 + 2.1e8*smooth(ramp(t, 74, 79))*(1-smooth(ramp(t, 99, 103.8)))
	case "arrive":
		target = 120 + 90*smooth(ramp(t, 104, 112))
	case "combat":
		target = 215 + 120*osc(t, 17, 0) + 60*osc(t, 6.3, .2)
	case "calm":
		target = 180 + 420*smooth(ramp(t, 188, 198))
	case "descend":
		target = 600 - 560*smooth(ramp(t, 200, 232))
		alt = 26000*math.Pow(1-ramp(t, 198, 235), 1.7) + 60
		vsi = -g.speed * 0.6 * (1 - 0.6*ramp(t, 225, 236))
	case "land":
		target = 8 * (1 - ramp(t, 236, 243))
		alt = 60 * (1 - smooth(ramp(t, 236, 244)))
		vsi = -g.speed * .9 * (1 - ramp(t, 239, 244))
	}
	if ph.name == "quantum" {
		g.speed = target
	} else {
		g.speed += (target - g.speed) * math.Min(1, dt*3)
	}
	landed := ph.name == "startup" || ph.name == "takeoff" && t < 28.5 || ph.name == "land" && t > 244

	if ph.i != g.gearCut {
		g.gearCut = -1
		g.gearTo = 0
		if ph.name == "startup" || t < 31 || t > 222 {
			g.gearTo = 1
		}
	}
	if g.gear < g.gearTo {
		g.gear = math.Min(g.gearTo, g.gear+dt/4)
	} else if g.gear > g.gearTo {
		g.gear = math.Max(g.gearTo, g.gear-dt/4)
	}
	gear := "RETRACTED"
	switch {
	case g.gear >= 1:
		gear = "DEPLOYED"
	case g.gear > 0 && g.gearTo == 1:
		gear = "DEPLOYING"
	case g.gear > 0:
		gear = "RETRACTING"
	}

	if ph.i != g.modeCut {
		g.modeCut = -1
		want := "SCM"
		if t >= 58 && t < 106 {
			want = "NAVIGATION"
		}
		if g.mode != want {
			g.mode, g.modeAt = want, now
		}
	}
	nav := g.mode == "NAVIGATION"

	boosting := combat && math.Mod(t, 14) > 8 || ph.name == "climb" && t < 50 && t > 43
	if boosting && g.boost > .02 {
		g.boost -= dt * .13
	} else {
		boosting = false
		g.boost = math.Min(1, g.boost+dt*.09)
	}
	gee := 1.0 + .03*osc(t, 2, 0)
	switch {
	case combat:
		gee = 2.6 + 2.4*osc(t, 7.3, 0) + 1.3*osc(t, 2.9, .3)
	case boosting:
		gee = 3.4 + .4*osc(t, 1.7, 0)
	case space:
		gee = .15 + .1*osc(t, 5, 0)
	}
	g.peakG = math.Max(g.peakG, math.Abs(gee))

	// shields: down in NAV, hit in combat
	hit := combat && math.Mod(t, 5.5) < .5
	face := int(t/5.5) % 4
	for i := range g.shield {
		switch {
		case !g.on["shields"] || !power || nav:
			g.shield[i] = math.Max(0, g.shield[i]-dt*.8)
		case hit && i == face:
			g.shield[i] = math.Max(0, g.shield[i]-dt*1.5)
		default:
			g.shield[i] = math.Min(1, g.shield[i]+dt*.05)
		}
	}
	if hit && g.shield[face] < .3 {
		g.hull = math.Max(.42, g.hull-dt*.35)
	} else if landed {
		g.hull = math.Min(1, g.hull+dt*.2)
	}
	level := (g.shield[0] + g.shield[1] + g.shield[2] + g.shield[3]) / 4
	missile := combat && (t > 134 && t < 143 || t > 162 && t < 169)

	ann := func(ok bool, bad string) string {
		if !power {
			return "OFF"
		}
		if ok {
			return "NOMINAL"
		}
		return bad
	}
	qdrv := "OFF"
	if nav && power {
		qdrv = "NOMINAL"
	}
	av := func(k string) obj { return obj{"enabled": power, "active": power && g.on[k]} }

	qt := obj{"state": "IDLE", "spool_ratio": 0.0, "calibration_ratio": 0.0}
	dest := obj{"id": "Stanton2", "display_name": "Crusader"}
	switch ph.name {
	case "align":
		qt = obj{"state": "ALIGNING", "spool_ratio": ramp(t, 62, 68), "calibration_ratio": ramp(t, 64, 73), "destination": dest}
	case "quantum":
		qt = obj{"state": "TRAVELING", "spool_ratio": 1.0, "calibration_ratio": 1.0, "destination": dest,
			"eta_seconds": 104 - t, "remaining_distance_m": 3.4e10*math.Pow(1-ramp(t, 74, 104), 1.2) + 1}
	case "arrive":
		qt["state"] = "COOLDOWN"
	}
	if !power {
		qt["state"] = "OFF"
	}

	instr := obj{
		"speed": g.speed, "hydrogen_fuel": 1 - .72*ramp(t, 27, 244) + .4*ramp(t, 245, 250), "quantum_fuel": 1 - .46*ramp(t, 74, 104),
		"g_meter":        obj{"current": gee, "max": g.peakG},
		"boost":          obj{"engaged": boosting, "output": map[bool]float64{true: 1, false: 0}[boosting], "reserves": g.boost, "critical": g.boost < .15},
		"radar_altitude": alt, "vertical_speed_indicator": vsi,
		"atmospheric_density": 0.0, "heading": math.Mod(214+40*osc(t, 90, 0)+map[bool]float64{true: 60 * osc(t, 23, 0), false: 0}[combat]+360, 360),
	}
	if !space {
		instr["altitude"] = alt + 212
		instr["atmospheric_density"] = 1.21 * math.Exp(-alt/8000)
	} else {
		instr["radar_altitude"] = math.MaxFloat32
	}
	open := "CLOSED"
	if landed && g.on["doors"] {
		open = "OPENED"
	}
	lock := "UNLOCKED"
	if g.on["locked"] {
		lock = "LOCKED"
	}
	f["vehicle"] = obj{"state": obj{
		"name": "Demo ship", "class_name": "DEMO_Ship", "manufacturer": "Simulated flight", "type": "SPACESHIP",
		"lights_enabled": power && g.on["lights"],
		"doors":          obj{"open_state": open, "lock_state": lock},
		"annunciators": obj{
			"pwr": ann(true, ""), "wpn": ann(g.on["weapons"], "MINOR_ON"), "thr": ann(g.on["engines"], "MAJOR_ON"),
			"shld": ann(nav || level > .45, "MAJOR_ON"), "cool": ann(!(combat && t > 150 && t < 158), "MINOR_FLASHING"), "qdrv": qdrv,
			"radr": ann(true, ""), "prox": ann(!(t > 230 && t < 244), "MINOR_FLASHING"), "hit": ann(!hit, "MAJOR_FLASHING"),
			"misl": ann(!missile, "MAJOR_FLASHING"),
		},
		"flight": obj{
			"state": obj{"is_landed": landed, "gear": gear, "vtol": map[bool]string{true: "DEPLOYED", false: "RETRACTED"}[g.gear > .5]},
			"settings": obj{
				"ifcs_coupled": av("coupled"), "ifcs_esp": av("esp"), "ifcs_gravity_compensation": av("gravcomp"), "ifcs_g_safe": av("gsafe"),
				"ifcs_cruise_mode": av("cruise"), "ifcs_spacebreak_enables_boost": true, "ifcs_speed_limiter": av("limiter"),
				"ifcs_proximity_assist": av("prox"), "ifcs_proximity_assist_landing": obj{"enabled": power, "active": power && g.gear > 0},
				"ifcs_stability": av("stab"), "ifcs_core": av("core"), "advanced_hud_enabled_scm": g.on["hud"], "advanced_hud_enabled_nav": g.on["hud"],
				"advanced_hud_labels": true, "course_prediction": false, "ifcs_wind_compensation": av("wind"), "ifcs_g_safe_disabled_by_boost": false,
				"ifcs_command_behaviour": av("surfaces"), "flight_light_amplification": g.on["amp"],
			},
			"instruments": instr,
		},
		"power": obj{
			"powerplants": power, "engines": power && g.on["engines"], "weapons": power && g.on["weapons"], "coolers": power, "life_support": power,
			"gravity_generators": power, "sensors": power, "shield_generators": power && g.on["shields"] && !nav, "shield_emitters": power && g.on["shields"] && !nav,
		},
		"shields": obj{"level": level, "faces": []any{g.shield[0], g.shield[1], g.shield[2], g.shield[3]}},
		"health":  g.hull, "master_mode": obj{"mode": g.mode, "spooled": now-g.modeAt > 3}, "quantum_travel": qt,
	}}
	f["weapons"] = g.weaponsFrame(t, combat)
	ax := func(p float64) obj {
		return obj{"resistance": math.Min(1, math.Abs(gee)/7+.05*math.Abs(osc(t, 3, p))), "damping": .2 + .1*osc(t, 5, p)}
	}
	f["force_feedback"] = obj{
		"angular": obj{"x": ax(0), "y": ax(.3), "z": ax(.6)}, "linear": obj{"x": ax(.1), "y": ax(.4), "z": ax(.7)},
		"gunfire": map[bool]float64{true: .7, false: 0}[combat && math.Mod(t, 3) < 1.2], "stick_shaker": math.Max(0, (math.Abs(gee)-5)/3),
	}
	return f
}

func (g *fakeGame) weaponsFrame(t float64, combat bool) obj {
	power := g.on["weapons"] && g.on["power"]
	gun := func(name string, preset, busy bool) obj {
		return obj{"name": name, "is_powered": power, "ready_to_fire": power && !busy, "contained_in_preset": preset}
	}
	overheated := combat && t > 146 && t < 153
	used := math.Floor(8 * ramp(t, 134, 143))
	return obj{
		"settings": obj{
			"fallback_convergence_distance": true, "magnified_ui": g.on["magnify"], "precision_lines": g.on["lines"], "staggered_fire": g.on["stagger"],
			"use_lag_pips": g.on["lag"], "use_single_pips": g.on["single"], "use_fading_pips": g.on["fade"], "gimbals_locked": g.on["gimbal"],
		},
		"preset_index": 0, "preset_name": "All weapons",
		"weapons":         []any{gun("Laser repeater, left", true, overheated), gun("Laser repeater, right", true, overheated), gun("Ballistic gatling, chin", true, false), gun("Turret cannon", false, false)},
		"countermeasures": []any{obj{"type": "DECOY", "amount": 48 - int(used*3)}, obj{"type": "NOISE", "amount": 6 - int(used/4)}},
	}
}

func (g *fakeGame) actorFrame(t, now float64, wall int64, ph demoPhase, seat string, sentRev *int) obj {
	combat := ph.name == "combat"
	place := func(id, name string) obj { return obj{"id": id, "display_name": name} }
	hier := []any{place("Stanton", "Stanton")}
	var law any = place("UEE", "UEE")
	outside, armistice, breathable, pressure, grav := -270.0, false, false, 0.0, 0.0
	switch {
	case t < 40:
		hier = append(hier, place("Stanton4", "microTech"), place("NewBabbage", "New Babbage"))
		law = place("microTech", "microTech")
		outside, armistice, breathable, pressure, grav = -14, true, true, .98, 1
	case t < 74:
		hier = append(hier, place("Stanton4", "microTech"))
		law = place("microTech", "microTech")
	case t < 104:
		law = nil
	case t < 198:
		hier = append(hier, place("Stanton2", "Crusader"))
		law = place("Crusader", "Crusader Industries")
	default:
		hier = append(hier, place("Stanton2", "Crusader"), place("Orison", "Orison"))
		law = place("Crusader", "Crusader Industries")
		outside, armistice, breathable, pressure, grav = 11, t > 232, true, 1.02, 1
	}
	if ph.name == "eva" {
		breathable, pressure, grav, outside = false, 0, 0, -120
	}
	health := 100 - 22*ramp(t, 140, 170) + 22*ramp(t, 252, 262)
	st := obj{
		"locomotion": "ON_FOOT", "seat_name": seat, "uec_balance": 1284350 + int(ramp(t, 246, 247))*42000,
		"location": obj{"hierarchy": hier, "armistice_zone": armistice}, "crime_stat": 0, "player_name": "Demo_Pilot",
	}
	if law != nil {
		st["location"].(obj)["jurisdiction"] = law
	}
	switch {
	case ph.name == "eva":
		st["locomotion"] = "EVA"
	case ph.name == "turret":
		st["locomotion"], st["crew_role"], st["operator_mode"] = "SEATED", "GUNNER", "TURRET"
	case ph.seated:
		op := "FLIGHT"
		switch {
		case combat:
			op = "COMBAT"
		case ph.name == "align" || ph.name == "quantum":
			op = "QUANTUM_NAVIGATION"
		case ph.name == "calm":
			op = "SCANNING"
		}
		st["locomotion"], st["crew_role"], st["operator_mode"] = "SEATED", "PILOT", op
	}
	// a contract with steps; details are sent once per revision, as the game does
	step := 0
	for i, at := range []float64{8, 104, 188, 246} {
		if t >= at {
			step = i + 1
		}
	}
	if step > 0 && step < 4 {
		rev := int(now/demoLoop)*10 + step
		c := obj{"revision": rev}
		if *sentRev != rev {
			*sentRev = rev
			objective := []string{"", "Fly to Crusader", "Destroy 5 raiders near the platform", "Land at Orison and report in"}[step]
			c["details"] = obj{
				"contract_id": "demo", "title": "Clear the approach", "giver_name": "Demo Security",
				"current_objective": obj{"text": objective}, "objectives_completed": step - 1, "objectives_total": 3,
				"ends_at_unix_ms": g.start.UnixMilli() + int64((math.Floor(now/demoLoop)*demoLoop+900)*1000),
			}
		}
		st["tracked_contract"] = c
	}
	return obj{
		"vitals": obj{
			"health": obj{"current": health, "max": 100}, "oxygen": obj{"current": map[bool]float64{true: .94 + .05*osc(t, 9, 0), false: .99}[combat], "max": 1},
			"hunger": obj{"current": 74 - 18*t/demoLoop + 18*ramp(t, 263, 266), "max": 100}, "thirst": obj{"current": 63 - 25*t/demoLoop + 25*ramp(t, 267, 270), "max": 100},
			"body_temperature": obj{"current": 36.8 + .3*osc(t, 60, 0), "max": 42}, "heart_rate": 68 + 6*osc(t, 11, 0) + 52*smooth(ramp(t, 112, 124))*(1-smooth(ramp(t, 184, 200))),
			"gravity": grav, "pressure": pressure, "intoxication_level": 0,
		},
		"state":       st,
		"environment": obj{"external_temperature": outside + .6*osc(t, 30, 0), "ambient_radiation_rate": .02 + .015*osc(t, 40, 0), "breathable_atmosphere": breathable},
	}
}

func (g *fakeGame) gameFrame(now float64, wall int64) obj {
	fps := 71 + 9*osc(now, 21, 0) + 4*osc(now, 5.7, .2)
	if math.Mod(now, 47) < 1.2 {
		fps = 34
	}
	ms := 1000 / fps
	return obj{"state": "IN_GAME", "menu_open": false, "game_mode": "SC_Default", "debug": obj{
		"fps": fps, "frame_time_ms": ms, "main_thread_ms": ms * .82, "render_thread_ms": ms * .46, "gpu_ms": ms * .93,
		"vram":                  obj{"used_mb": 9600 + int(700*osc(now, 80, 0)), "budget_mb": 15400},
		"network":               obj{"ping_ms": 31 + 5*osc(now, 13, 0), "packet_loss_percent": 0.0, "bits_per_second_in": 1850000 + int(500000*osc(now, 9, 0)), "bits_per_second_out": 164000},
		"server":                obj{"fps": 24 + 5*osc(now, 33, 0), "min_frame_time_ms": 29, "max_frame_time_ms": 61, "hitch_count": int(now / 120)},
		"universe_time_unix_ms": wall + 930*365*86400*1000, "shard_id": "demo-shard", "shard_name": "Demo shard",
	}}
}

func (g *fakeGame) stop() { _ = g.srv.Shutdown(context.Background()) }
