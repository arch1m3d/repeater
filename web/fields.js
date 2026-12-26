// Field to action links and some limits follow fields.toml of the Star Citizen SDK (Cloud Imperium
// Games), under the Star Citizen Developer Terms and Licence; see NOTICE.md.
//
// What each telemetry field is called, how it reads, and which button changes it.
// The list of fields itself comes from the schema, so a field missing here still shows up.

const L = (label, name, group, kind = 'num', o = {}) => ({ label, name, group, kind, ...o });
const FI = 'vehicle.state.flight.instruments.';
const FS = 'vehicle.state.flight.settings.';
const FT = 'vehicle.state.flight.state.';
const VS = 'vehicle.state.';
const PW = 'vehicle.state.power.';
const AN = 'vehicle.state.annunciators.';
const DB = 'game.debug.';

// These fields have no "not set" in the schema: when the game leaves them out, they arrive as 0.
// It does so in seats that do not fly the ship, so there a plain 0 means unknown and not empty.
const pilotOnly = id => f => {
  const v = at(f, id);
  return v === 0 && f?.actor?.state?.crew_role !== 'PILOT' ? undefined : v;
};
export const META = {
  [FI + 'speed']: L('Speed', 'Speed', 'Flight', 'num', { dim: 'speed', dec: 0, lo: 0, hi: 350 }),
  [FI + 'altitude']: L('Altitude', 'Altitude above sea level', 'Flight', 'num', { dim: 'length', dec: 0, lo: 0, hi: 10000 }),
  [FI + 'radar_altitude']: L('Radar alt', 'Altitude above ground', 'Flight', 'num', { dim: 'length', dec: 0, lo: 0, hi: 1000 }),
  [FI + 'vertical_speed_indicator']: L('Climb', 'Vertical speed', 'Flight', 'num', { dim: 'vspeed', dec: 1, lo: -100, hi: 100 }),
  [FI + 'heading']: L('Heading', 'Compass heading', 'Flight', 'num', { unit: '°', dec: 0, lo: 0, hi: 360 }),
  [FI + 'atmospheric_density']: L('Air density', 'Atmospheric density', 'Flight', 'num', { unit: 'kg/m³', dec: 3, lo: 0, hi: 1.5 }),
  [FI + 'g_meter']: L('G force', 'G force', 'Flight', 'gauge', { unit: 'G', dec: 1, lo: -4, hi: 10, high: [6, 8], peak: true }),
  [FI + 'hydrogen_fuel']: L('Hydrogen', 'Hydrogen fuel', 'Flight', 'ratio', { low: [50, 20], get: pilotOnly(FI + 'hydrogen_fuel') }),
  [FI + 'quantum_fuel']: L('Quantum fuel', 'Quantum fuel', 'Quantum', 'ratio', { low: [50, 20] }),
  [FI + 'boost.reserves']: L('Boost', 'Boost reserve', 'Flight', 'ratio', { get: pilotOnly(FI + 'boost.reserves'), low: [40, 20] }),
  [FI + 'boost.output']: L('Boost output', 'Boost output', 'Flight', 'ratio'),
  [FI + 'boost.engaged']: L('Boosting', 'Boost engaged', 'Flight', 'bool', { on: 'Engaged', off: 'Off' }),
  [FI + 'boost.critical']: L('Boost low', 'Boost reserve critical', 'Flight', 'bool', { on: 'Critical', off: 'Normal', tone: v => v ? 'bad' : 'off' }),

  [FT + 'is_landed']: L('Landed', 'Landed', 'Ship', 'bool', { on: 'Landed', off: 'Airborne' }),
  [FT + 'gear']: L('Gear', 'Landing gear', 'Ship', 'enum', { act: 'v_toggle_landing_system' }),
  [FT + 'vtol']: L('VTOL', 'VTOL thrusters', 'Ship', 'enum', { act: 'v_vtol_toggle' }),
  [FT + 'transformation']: L('Transform', 'Ship transformation', 'Ship', 'enum', { act: 'v_transform_cycle' }),

  [FS + 'ifcs_coupled']: L('Coupled', 'Coupled flight', 'Flight assist', 'avail', { act: 'v_ifcs_vector_decoupling_toggle' }),
  [FS + 'ifcs_esp']: L('ESP', 'Enhanced stick precision', 'Flight assist', 'avail', { act: 'v_ifcs_toggle_esp' }),
  [FS + 'ifcs_gravity_compensation']: L('Gravity comp', 'Gravity compensation', 'Flight assist', 'avail', { act: 'v_ifcs_gravity_compensation_toggle' }),
  [FS + 'ifcs_g_safe']: L('G-safe', 'G-force safety', 'Flight assist', 'avail', { act: 'v_ifcs_toggle_gforce_safety' }),
  [FS + 'ifcs_cruise_mode']: L('Cruise', 'Cruise control', 'Flight assist', 'avail', { act: 'v_ifcs_throttle_swap_mode' }),
  [FS + 'ifcs_speed_limiter']: L('Limiter', 'Speed limiter', 'Flight assist', 'avail', { act: 'v_ifcs_speed_limiter_toggle' }),
  [FS + 'ifcs_proximity_assist']: L('Proximity', 'Proximity assist', 'Flight assist', 'avail', { act: 'v_ifcs_proximity_assist_toggle' }),
  [FS + 'ifcs_proximity_assist_landing']: L('Prox landing', 'Proximity assist when landing', 'Flight assist', 'avail'),
  [FS + 'ifcs_stability']: L('Stability', 'Stability assist', 'Flight assist', 'avail', { act: 'v_ifcs_stability_toggle' }),
  [FS + 'ifcs_core']: L('IFCS core', 'Flight computer core', 'Flight assist', 'avail', { act: 'v_ifcs_core_toggle' }),
  [FS + 'ifcs_wind_compensation']: L('Wind comp', 'Wind compensation', 'Flight assist', 'avail', { act: 'v_ifcs_wind_compensation_toggle' }),
  [FS + 'ifcs_command_behaviour']: L('Surfaces', 'Control surfaces hold attitude', 'Flight assist', 'avail', { act: 'v_ifcs_command_toggle' }),
  [FS + 'ifcs_spacebreak_enables_boost']: L('Brake boost', 'Space brake uses boost', 'Flight assist', 'bool'),
  [FS + 'ifcs_g_safe_disabled_by_boost']: L('Boost frees G', 'Boost switches G-safe off', 'Flight assist', 'bool'),
  [FS + 'advanced_hud_enabled_scm']: L('HUD in SCM', 'Advanced HUD in SCM mode', 'Flight assist', 'bool'),
  [FS + 'advanced_hud_enabled_nav']: L('HUD in NAV', 'Advanced HUD in NAV mode', 'Flight assist', 'bool'),
  [FS + 'advanced_hud_labels']: L('HUD labels', 'Extra HUD labels', 'Flight assist', 'bool'),
  [FS + 'course_prediction']: L('Course line', 'Course prediction', 'Flight assist', 'bool'),
  [FS + 'flight_light_amplification']: L('Night vision', 'Cockpit light amplification', 'Ship', 'bool', { act: 'v_light_amplification_toggle' }),

  [VS + 'name']: L('Ship', 'Ship name', 'Ship', 'text'),
  [VS + 'class_name']: L('Class', 'Internal class name', 'Ship', 'text'),
  [VS + 'manufacturer']: L('Maker', 'Manufacturer', 'Ship', 'text'),
  [VS + 'type']: L('Type', 'Vehicle type', 'Ship', 'enum'),
  [VS + 'health']: L('Hull', 'Hull health', 'Ship', 'ratio', { low: [70, 40] }),
  [VS + 'lights_enabled']: L('Lights', 'Outside lights', 'Ship', 'bool', { act: 'v_lights' }),
  [VS + 'doors.open_state']: L('Doors', 'Doors', 'Ship', 'enum', { act: 'v_toggle_all_doors', words: { OPENED: 'Open', CLOSED: 'Closed' }, tone: v => v === 'OPENED' ? 'warn' : v === 'CLOSED' ? 'off' : 'na' }),
  [VS + 'doors.lock_state']: L('Door locks', 'Door locks', 'Ship', 'enum', { act: 'v_toggle_all_doorlocks', tone: v => v === 'LOCKED' ? 'on' : v === 'UNLOCKED' ? 'off' : 'na' }),
  [VS + 'shields.level']: L('Shields', 'Shield level', 'Shields and weapons', 'ratio', { low: [50, 25] }),
  [VS + 'master_mode.mode']: L('Master mode', 'Master mode', 'Ship', 'enum', { words: { UNSPECIFIED: 'SMP', NAVIGATION: 'NAV', SCM: 'SCM', STEALTH: 'Stealth' }, tone: () => 'on' }),
  [VS + 'master_mode.spooled']: L('Mode ready', 'Master mode spooled', 'Ship', 'bool', { on: 'Ready', off: 'Spooling', tone: v => v ? 'on' : 'warn' }),
  [VS + 'quantum_travel.state']: L('Drive', 'Quantum drive', 'Quantum', 'enum', { words: { TRAVELING: 'Travelling' }, tone: v => ({ OFF: 'off', IDLE: 'off', ALIGNING: 'warn', TRAVELING: 'on', COOLDOWN: 'warn' })[v] || 'na' }),
  [VS + 'quantum_travel.spool_ratio']: L('Spool', 'Quantum spool', 'Quantum', 'ratio'),
  [VS + 'quantum_travel.calibration_ratio']: L('Calibration', 'Quantum calibration', 'Quantum', 'ratio'),
  [VS + 'quantum_travel.destination.display_name']: L('Destination', 'Quantum destination', 'Quantum', 'text', { tone: () => 'target' }),
  [VS + 'quantum_travel.eta_seconds']: L('Arrival in', 'Quantum arrival in', 'Quantum', 'duration', { lo: 0, hi: 600 }),
  [VS + 'quantum_travel.remaining_distance_m']: L('Distance', 'Quantum distance left', 'Quantum', 'num', { dim: 'length', dec: 1 }),

  [PW + 'powerplants']: L('Power plants', 'Power plants', 'Power', 'bool'),
  [PW + 'engines']: L('Engines', 'Engines', 'Power', 'bool', { act: 'v_power_toggle_thrusters' }),
  [PW + 'weapons']: L('Weapons', 'Weapon power', 'Power', 'bool', { act: 'v_power_toggle_weapons' }),
  [PW + 'coolers']: L('Coolers', 'Coolers', 'Power', 'bool'),
  [PW + 'life_support']: L('Life support', 'Life support', 'Power', 'bool'),
  [PW + 'gravity_generators']: L('Gravity gen', 'Gravity generators', 'Power', 'bool'),
  [PW + 'sensors']: L('Sensors', 'Radar and sensors', 'Power', 'bool'),
  [PW + 'shield_generators']: L('Shields', 'Shield generators', 'Power', 'bool', { act: 'v_power_toggle_shields' }),
  [PW + 'shield_emitters']: L('Emitters', 'Shield emitters', 'Power', 'bool'),

  [AN + 'pwr']: L('PWR', 'Power warning', 'Warnings', 'ann'),
  [AN + 'wpn']: L('WPN', 'Weapons warning', 'Warnings', 'ann'),
  [AN + 'thr']: L('THR', 'Thruster warning', 'Warnings', 'ann'),
  [AN + 'shld']: L('SHLD', 'Shield warning', 'Warnings', 'ann'),
  [AN + 'cool']: L('COOL', 'Cooling warning', 'Warnings', 'ann'),
  [AN + 'qdrv']: L('QDRV', 'Quantum drive warning', 'Warnings', 'ann'),
  [AN + 'radr']: L('RADR', 'Radar warning', 'Warnings', 'ann'),
  [AN + 'prox']: L('PROX', 'Proximity warning', 'Warnings', 'ann'),
  [AN + 'hit']: L('HIT', 'Hit warning', 'Warnings', 'ann'),
  [AN + 'misl']: L('MISL', 'Missile warning', 'Warnings', 'ann'),

  'weapons.settings.gimbals_locked': L('Gimbals', 'Gimbals locked forward', 'Shields and weapons', 'bool', { on: 'Locked', off: 'Free', act: 'v_weapon_gimbals_state_toggle' }),
  'weapons.settings.staggered_fire': L('Stagger', 'Staggered fire', 'Shields and weapons', 'bool', { act: 'v_weapon_staggered_fire_toggle' }),
  'weapons.settings.precision_lines': L('Aim lines', 'Precision aiming lines', 'Shields and weapons', 'bool', { act: 'v_weapon_pip_prec_line_toggle' }),
  'weapons.settings.use_single_pips': L('Single pip', 'One shared pip', 'Shields and weapons', 'bool', { act: 'v_weapon_pip_combination_type_toggle' }),
  'weapons.settings.use_lag_pips': L('Lag pips', 'Lag pips instead of lead', 'Shields and weapons', 'bool', { act: 'v_weapon_pip_toggle_lead_lag' }),
  'weapons.settings.use_fading_pips': L('Pip fade', 'Fading pips', 'Shields and weapons', 'bool', { act: 'v_weapon_pip_fade_toggle' }),
  'weapons.settings.magnified_ui': L('Magnify', 'Magnified weapon display', 'Shields and weapons', 'bool', { act: 'v_weapon_ui_scale_toggle' }),
  'weapons.settings.fallback_convergence_distance': L('Convergence', 'Fallback convergence distance', 'Shields and weapons', 'bool'),
  'weapons.preset_index': L('Preset no.', 'Weapon preset number', 'Shields and weapons', 'count'),
  'weapons.preset_name': L('Preset', 'Weapon preset', 'Shields and weapons', 'text'),
  'turret.light_amplification': L('Turret night', 'Turret light amplification', 'Shields and weapons', 'bool', { act: 'v_light_amplification_toggle' }),

  'actor.vitals.health': L('Health', 'Health', 'You', 'gauge', { dec: 0, low: [50, 25] }),
  'actor.vitals.oxygen': L('Blood oxygen', 'Blood oxygen', 'You', 'gauge', { unit: '%', mul: 100, dec: 0, low: [50, 25] }),
  'actor.vitals.hunger': L('Food', 'Food level', 'You', 'gauge', { dec: 0, low: [30, 15] }),
  'actor.vitals.thirst': L('Water', 'Water level', 'You', 'gauge', { dec: 0, low: [30, 15] }),
  'actor.vitals.body_temperature': L('Body temp', 'Body temperature', 'You', 'gauge', { dim: 'temp', dec: 1, lo: 30, hi: 42, low: [35.5, 35], high: [38, 39] }),
  'actor.vitals.heart_rate': L('Heart rate', 'Heart rate', 'You', 'num', { unit: 'bpm', dec: 0, lo: 40, hi: 200, high: [130, 170] }),
  'actor.vitals.gravity': L('Gravity', 'Local gravity', 'Surroundings', 'num', { unit: 'G', dec: 2, lo: 0, hi: 2 }),
  'actor.vitals.pressure': L('Pressure', 'Air pressure', 'Surroundings', 'num', { dim: 'pressure', dec: 0, lo: 0, hi: 2 }),
  'actor.vitals.intoxication_level': L('Intoxication', 'Intoxication', 'You', 'level', { levels: ['Sober', 'Mild', 'Intoxicated', 'Overdosed'], tone: v => ['off', 'warn', 'warn', 'bad'][v] || 'na' }),
  'actor.environment.external_temperature': L('Outside temp', 'Outside temperature', 'Surroundings', 'num', { dim: 'temp', dec: 0, lo: -100, hi: 100, low: [-20, -60], high: [40, 70] }),
  'actor.environment.ambient_radiation_rate': L('Radiation', 'Ambient radiation', 'Surroundings', 'num', { dec: 3, lo: 0, hi: 2, high: [0.3, 0.7] }),
  'actor.environment.breathable_atmosphere': L('Air', 'Breathable air', 'Surroundings', 'bool', { on: 'Breathable', off: 'Not breathable', tone: v => v ? 'on' : 'warn' }),
  'actor.state.locomotion': L('Movement', 'Movement', 'You', 'enum', { words: { ON_FOOT: 'On foot', EVA: 'EVA', SEATED: 'Seated' }, tone: () => 'off' }),
  'actor.state.crew_role': L('Role', 'Crew role', 'You', 'enum', { tone: () => 'off' }),
  'actor.state.seat_name': L('Seat', 'Seat', 'You', 'text'),
  'actor.state.uec_balance': L('Balance', 'aUEC balance', 'You', 'money', { priv: true }),
  'actor.state.operator_mode': L('Operator mode', 'Operator mode', 'You', 'enum', { tone: () => 'on' }),
  'actor.state.location.armistice_zone': L('Armistice', 'Armistice zone', 'Surroundings', 'bool', { on: 'Armistice', off: 'Open' }),
  'actor.state.location.jurisdiction.display_name': L('Law', 'Jurisdiction', 'Surroundings', 'text'),
  'actor.state.crime_stat': L('CrimeStat', 'CrimeStat', 'You', 'count', { high: [1, 3], lo: 0, hi: 5 }),
  'actor.state.player_name': L('Player', 'Player name', 'You', 'text', { priv: true }),
  'actor.state.tracked_contract.details.title': L('Contract', 'Contract title', 'Contract', 'text'),
  'actor.state.tracked_contract.details.giver_name': L('From', 'Contract giver', 'Contract', 'text'),
  'actor.state.tracked_contract.details.current_objective.text': L('Objective', 'Current objective', 'Contract', 'text'),
  'actor.state.tracked_contract.details.objectives_completed': L('Done', 'Objectives completed', 'Contract', 'count'),
  'actor.state.tracked_contract.details.objectives_total': L('Objectives', 'Objectives in total', 'Contract', 'count'),
  'actor.state.tracked_contract.details.ends_at_unix_ms': L('Ends at', 'Contract ends at', 'Contract', 'time'),
  'actor.state.tracked_contract.details.contract_id': L('Contract ID', 'Contract ID', 'Contract', 'text'),
  'actor.state.tracked_contract.revision': L('Revision', 'Contract revision', 'Contract', 'count', { raw: true }),

  'game.state': L('Game', 'Game state', 'Game', 'enum', { words: { FRONT_END: 'Main menu', LOADING: 'Loading', IN_GAME: 'In game' }, tone: () => 'off' }),
  'game.menu_open': L('Menu', 'Pause menu open', 'Game', 'bool', { on: 'Open', off: 'Closed' }),
  'game.game_mode': L('Mode', 'Game mode', 'Game', 'text'),
  [DB + 'fps']: L('FPS', 'Frames per second', 'Performance', 'num', { unit: 'fps', dec: 0, lo: 0, hi: 120, low: [40, 25] }),
  [DB + 'frame_time_ms']: L('Frame time', 'Frame time', 'Performance', 'num', { unit: 'ms', dec: 1, lo: 0, hi: 50, high: [25, 40] }),
  [DB + 'main_thread_ms']: L('Main thread', 'Main thread time', 'Performance', 'num', { unit: 'ms', dec: 1, lo: 0, hi: 50 }),
  [DB + 'render_thread_ms']: L('Render thread', 'Render thread time', 'Performance', 'num', { unit: 'ms', dec: 1, lo: 0, hi: 50 }),
  [DB + 'gpu_ms']: L('GPU', 'GPU frame time', 'Performance', 'num', { unit: 'ms', dec: 1, lo: 0, hi: 50 }),
  [DB + 'vram.used_mb']: L('VRAM used', 'Video memory used', 'Performance', 'num', { dim: 'mib', dec: 1 }),
  [DB + 'vram.budget_mb']: L('VRAM budget', 'Video memory budget', 'Performance', 'num', { dim: 'mib', dec: 1 }),
  [DB + 'network.ping_ms']: L('Ping', 'Ping', 'Server', 'num', { unit: 'ms', dec: 0, lo: 0, hi: 250, high: [100, 180] }),
  [DB + 'network.packet_loss_percent']: L('Packet loss', 'Packet loss', 'Server', 'num', { unit: '%', dec: 1, lo: 0, hi: 10, high: [1, 4] }),
  [DB + 'network.bits_per_second_in']: L('Download', 'Data received', 'Server', 'num', { dim: 'bits', dec: 2 }),
  [DB + 'network.bits_per_second_out']: L('Upload', 'Data sent', 'Server', 'num', { dim: 'bits', dec: 2 }),
  [DB + 'server.fps']: L('Server FPS', 'Server frames per second', 'Server', 'num', { unit: 'fps', dec: 1, lo: 0, hi: 30, low: [15, 7] }),
  [DB + 'server.min_frame_time_ms']: L('Server min', 'Shortest server frame', 'Server', 'num', { unit: 'ms', dec: 0 }),
  [DB + 'server.max_frame_time_ms']: L('Server max', 'Longest server frame', 'Server', 'num', { unit: 'ms', dec: 0 }),
  [DB + 'server.hitch_count']: L('Hitches', 'Slow server frames', 'Server', 'count'),
  [DB + 'shard_name']: L('Shard', 'Shard name', 'Server', 'text'),
  [DB + 'shard_id']: L('Shard ID', 'Shard ID', 'Server', 'text'),
  [DB + 'universe_time_unix_ms']: L('Universe time', 'In-game clock', 'Game', 'time', { utc: true }),
  'header.sequence': L('Frame no.', 'Frame number', 'Game', 'count'),
  'header.game_time_unix_ms': L('Server clock', 'Server clock', 'Game', 'time'),
  'force_feedback.gunfire': L('Gunfire', 'Gunfire recoil', 'Force feedback', 'ratio'),
  'force_feedback.stick_shaker': L('Stick shaker', 'Stick shaker', 'Force feedback', 'ratio', { high: [30, 70] }),
};
for (const [k, names] of [['angular', ['Pitch', 'Roll', 'Yaw']], ['linear', ['Lateral', 'Forward', 'Vertical']]]) {
  ['x', 'y', 'z'].forEach((a, i) => {
    META[`force_feedback.${k}.${a}.resistance`] = L(names[i] + ' resist', names[i] + ' resistance', 'Force feedback', 'ratio');
    META[`force_feedback.${k}.${a}.damping`] = L(names[i] + ' damp', names[i] + ' damping', 'Force feedback', 'ratio');
  });
}

export const GROUPS = ['Flight', 'Ship', 'Flight assist', 'Power', 'Shields and weapons', 'Warnings', 'Quantum', 'You', 'Surroundings', 'Contract', 'Performance', 'Server', 'Game', 'Force feedback', 'Raw fields'];

export function at(frame, path) {
  let v = frame;
  for (const k of path.split('.')) {
    if (v == null) return undefined;
    v = v[k];
  }
  return v === null ? undefined : v;
}

// Values the game does not send as one field, worked out from those it does.
const sum = (f, t) => {
  const l = at(f, 'weapons.countermeasures');
  if (!l) return undefined;
  const m = l.filter(c => c.type === t);
  return m.length ? m.reduce((n, c) => n + c.amount, 0) : undefined;
};
const face = i => f => {
  const s = at(f, 'vehicle.state.shields.faces');
  return s && s[i] !== undefined && s[i] !== null ? s[i] : undefined;
};
const place = pick => f => {
  const h = at(f, 'actor.state.location.hierarchy');
  return h && h.length ? pick(h.map(x => x.display_name || x.id)) : undefined;
};
export const DERIVED = {
  'x.shield.front': L('Front', 'Front shield', 'Shields and weapons', 'ratio', { low: [50, 25], get: face(0) }),
  'x.shield.back': L('Back', 'Back shield', 'Shields and weapons', 'ratio', { low: [50, 25], get: face(1) }),
  'x.shield.left': L('Left', 'Left shield', 'Shields and weapons', 'ratio', { low: [50, 25], get: face(2) }),
  'x.shield.right': L('Right', 'Right shield', 'Shields and weapons', 'ratio', { low: [50, 25], get: face(3) }),
  'x.decoys': L('Decoys', 'Decoys left', 'Shields and weapons', 'count', { get: f => sum(f, 'DECOY') }),
  'x.noise': L('Noise', 'Noise left', 'Shields and weapons', 'count', { get: f => sum(f, 'NOISE') }),
  'x.ready': L('Guns ready', 'Weapons ready to fire', 'Shields and weapons', 'count', { get: f => at(f, 'weapons.weapons')?.filter(w => w.ready_to_fire).length }),
  'x.guns': L('Guns', 'Weapons installed', 'Shields and weapons', 'count', { get: f => at(f, 'weapons.weapons')?.length }),
  'x.power': L('All power', 'Any power system on', 'Power', 'bool', { act: 'v_power_toggle', get: f => { const p = at(f, 'vehicle.state.power'); return p && Object.values(p).some(Boolean); } }),
  'x.climbangle': L('Climb angle', 'Climb angle, from speed and vertical speed', 'Flight', 'num', { unit: '°', dec: 0, lo: -90, hi: 90, get: climbAngle }),
  'x.system': L('System', 'Star system', 'Surroundings', 'text', { get: place(h => h[0]) }),
  'x.place': L('Location', 'Innermost location', 'Surroundings', 'text', { get: place(h => h[h.length - 1]) }),
  'x.path': L('Where', 'Full location', 'Surroundings', 'text', { get: place(h => h.join(', ')) }),
  'x.contractleft': L('Time left', 'Contract time left', 'Contract', 'duration', { low: [600, 120], get: f => { const e = at(f, 'actor.state.tracked_contract.details.ends_at_unix_ms'); return e === undefined ? undefined : Math.max(0, (e - (at(f, 'header.game_time_unix_ms') || Date.now())) / 1000); } }),
  'x.vram': L('VRAM', 'Video memory in use', 'Performance', 'ratio', { high: [85, 95], get: f => { const v = at(f, DB + 'vram'); return v && v.budget_mb ? v.used_mb / v.budget_mb : undefined; } }),
};

export function climbAngle(f) {
  const i = at(f, 'vehicle.state.flight.instruments');
  if (!i || i.altitude == null || !(i.speed > 2)) return undefined;
  return Math.asin(Math.max(-1, Math.min(1, i.vertical_speed_indicator / i.speed))) * 180 / Math.PI;
}

export const DIMS = {
  speed: { label: 'Speed', def: 'km/h', units: { 'km/h': 3.6, 'm/s': 1, 'mph': 2.236936, 'kn': 1.943844 } },
  vspeed: { label: 'Vertical speed', def: 'm/s', units: { 'm/s': 1, 'km/h': 3.6, 'ft/min': 196.8504 } },
  length: { label: 'Altitude and distance', def: 'm', units: { 'm': 1, 'ft': 3.28084 } },
  temp: { label: 'Temperature', def: '°C', units: { '°C': 1, '°F': 1, 'K': 1 } },
  pressure: { label: 'Pressure', def: 'hPa', units: { 'hPa': 1013.25, 'atm': 1, 'kPa': 101.325 } },
  mib: { label: 'Memory', def: 'GB', units: { 'GB': 1 / 1024, 'MB': 1 } },
  bits: { label: 'Data rate', def: 'Mbit/s', units: { 'Mbit/s': 1e-6, 'kB/s': 1 / 8000 } },
};

export function humanize(s) {
  s = String(s).replace(/_/g, ' ').toLowerCase().trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
}

// buildCatalog joins the schema with the names above. Every leaf of the schema gets an entry.
export function buildCatalog(schema) {
  const cat = new Map();
  const add = (id, m, doc, values) => cat.set(id, { id, doc: doc || '', values, group: 'Raw fields', get: f => at(f, id), ...m });
  const parentKind = {};
  for (const s of schema) {
    if (s.repeated) continue;
    const m = META[s.path];
    if (s.type === 'message') {
      if (s.message === 'Gauge' || s.message === 'Availability') {
        parentKind[s.path] = 1;
        add(s.path, m || L(humanize(s.path.split('.').pop()), s.path, 'Raw fields', s.message === 'Gauge' ? 'gauge' : 'avail'), s.doc);
      }
      continue;
    }
    const parent = s.path.slice(0, s.path.lastIndexOf('.'));
    const kind = { number: s.integer ? 'count' : 'num', bool: 'bool', string: 'text', enum: 'enum' }[s.type];
    const leaf = s.path.split('.').pop();
    const auto = L(humanize(parentKind[parent] ? parent.split('.').pop() + ' ' + leaf : leaf), s.path, 'Raw fields', kind, { raw: true, dec: 2 });
    add(s.path, m || auto, s.doc, s.values);
  }
  for (const [id, m] of Object.entries(DERIVED)) add(id, m, 'Worked out by Repeater');
  return cat;
}

const nf = {};
export function num(v, dec) {
  const k = dec;
  nf[k] ||= new Intl.NumberFormat('en-US', { minimumFractionDigits: dec, maximumFractionDigits: dec });
  const s = nf[k].format(v).replace(/,/g, '\u2009');
  return /^-0(\.0*)?$/.test(s) ? s.slice(1) : s.replace('-', '\u2212');
}
export function big(v) {
  const a = Math.abs(v);
  if (a >= 1e9) return num(v / 1e9, 2) + 'G';
  if (a >= 1e6) return num(v / 1e6, a >= 1e8 ? 0 : 1) + 'M';
  return num(v, 0);
}
export function duration(s) {
  s = Math.ceil(Math.max(0, s));
  const h = Math.floor(s / 3600), m = Math.floor(s / 60) % 60, p = n => String(n).padStart(2, '0');
  return h ? `${h}:${p(m)}:${p(s % 60)}` : `${m}:${p(s % 60)}`;
}
function distance(m, dec) {
  const a = Math.abs(m);
  if (a >= 1e9) return [num(m / 1e9, 2), 'Gm'];
  if (a >= 1e6) return [num(m / 1e6, 2), 'Mm'];
  if (a >= 1e5) return [num(m / 1e3, 0), 'km'];
  if (a >= 1e4) return [num(m / 1e3, 1), 'km'];
  return [num(m, Math.min(dec, a < 100 ? 1 : 0)), 'm'];
}

// scalar turns a raw value into the number a person reads, in their unit.
export function scalar(fd, raw, units, own) {
  if (typeof raw === 'object' && raw) raw = raw.current;
  if (typeof raw === 'boolean') return raw ? 1 : 0;
  if (typeof raw !== 'number' || !isFinite(raw)) return undefined;
  if (fd.kind === 'ratio') return raw * 100;
  if (fd.mul) return raw * fd.mul;
  if (fd.dim) {
    const u = unitOf(fd, units, own);
    if (fd.dim === 'temp') return u === '°F' ? raw * 1.8 + 32 : u === 'K' ? raw + 273.15 : raw;
    return raw * DIMS[fd.dim].units[u];
  }
  return raw;
}
export function unitOf(fd, units, own) {
  if (fd.kind === 'ratio') return '%';
  if (fd.dim) {
    const d = DIMS[fd.dim];
    return d.units[own] ? own : d.units[units?.[fd.dim]] ? units[fd.dim] : d.def;
  }
  return fd.unit || '';
}
export function maxOf(fd, raw, units, own) {
  if (fd.kind === 'ratio') return 100;
  if (fd.hi !== undefined) return scalar(fd, fd.hi, units, own);
  if (fd.kind === 'gauge' && raw && raw.max > 0) return raw.max * (fd.mul || 1);
  return undefined;
}
export function minOf(fd, units, own) {
  if (fd.kind === 'ratio' || fd.lo === undefined) return 0;
  return scalar(fd, fd.lo, units, own);
}

export const NONE = '–';

// text gives [value, unit] for any field, [NONE, ''] when the game sends nothing.
export function text(fd, raw, units, o = {}) {
  if (raw === undefined || raw === null) return [NONE, ''];
  if (fd.priv && o.hide) return ['Hidden', ''];
  switch (fd.kind) {
    case 'bool': return [raw ? fd.on || 'On' : fd.off || 'Off', ''];
    case 'avail': return [!raw.enabled ? 'Not available' : raw.active ? 'On' : 'Off', ''];
    case 'text': return [raw === '' ? NONE : String(raw), ''];
    case 'enum': return [fd.words?.[raw] || (raw === 'UNSPECIFIED' ? NONE : humanize(raw)), ''];
    case 'ann': return [{ NOMINAL: 'Normal', OFF: 'Off', MINOR_FLASHING: 'Caution', MINOR_ON: 'Caution', MAJOR_FLASHING: 'Warning', MAJOR_ON: 'Warning' }[raw] || NONE, ''];
    case 'level': return [fd.levels[Math.max(0, Math.min(fd.levels.length - 1, raw))], ''];
    case 'duration': return [duration(raw), ''];
    case 'time': {
      if (!raw) return [NONE, ''];
      const d = new Date(raw);
      return [isNaN(d) ? NONE : d.toLocaleTimeString('de-CH', { hour: '2-digit', minute: '2-digit', second: '2-digit', ...(fd.utc ? { timeZone: 'UTC' } : {}) }), ''];
    }
    case 'money': return raw === 0 ? [NONE, ''] : [num(raw, 0), 'aUEC'];
  }
  const v = scalar(fd, raw, units, o.unit);
  if (v === undefined) return [NONE, ''];
  const u = unitOf(fd, units, o.unit);
  const dec = o.dec ?? fd.dec ?? 0;
  if (fd.dim === 'length' && u === 'm' && o.dec === undefined) return distance(v, dec);
  if (Math.abs(v) >= 1e6 && fd.kind !== 'count') return [big(v), u];
  return [num(v, dec), u];
}

// tone says how a value should look: on, off, na, warn, bad, target or '' (plain).
export function tone(fd, raw, units, o = {}) {
  if (raw === undefined || raw === null) return 'na';
  const low = o.low || fd.low, high = o.high || fd.high;
  const custom = o.low || o.high;
  if (fd.tone && !custom) return fd.tone(raw);
  switch (fd.kind) {
    case 'bool': return raw ? 'on' : 'off';
    case 'avail': return !raw.enabled ? 'na' : raw.active ? 'on' : 'off';
    case 'ann': return { NOMINAL: 'on', OFF: 'off', MINOR_FLASHING: 'warn', MINOR_ON: 'warn', MAJOR_FLASHING: 'bad', MAJOR_ON: 'bad' }[raw] || 'na';
    case 'enum': return { DEPLOYED: 'on', RETRACTED: 'off', DEPLOYING: 'warn', RETRACTING: 'warn', UNSPECIFIED: 'na' }[raw] || '';
    case 'text': return '';
  }
  // The built-in limits are in the base unit; limits typed by the player are in the unit shown.
  const v = custom ? scalar(fd, raw, units, o.unit) : fd.dim ? (typeof raw === 'object' ? raw.current : raw) : scalar(fd, raw, units);
  if (v === undefined) return '';
  const n = x => typeof x === 'number' && isFinite(x);
  if (low && n(low[1]) && v <= low[1] || high && n(high[1]) && v >= high[1]) return 'bad';
  if (low && n(low[0]) && v <= low[0] || high && n(high[0]) && v >= high[0]) return 'warn';
  return '';
}
export const flashing = raw => typeof raw === 'string' && raw.endsWith('_FLASHING');

// ---------------------------------------------------------------- actions

const ACT = {
  mobiglas: 'mobiGlas', toggleEquipHelmet: 'Helmet', toggle_flashlight: 'Flashlight', v_starmap: 'Star map', visor_wipe: 'Wipe visor', pc_pit_inventory: 'Inventory',
  v_lights: 'Lights', v_lights_on: 'Lights on', v_lights_off: 'Lights off',
  foip_cyclechannel: 'Next voice channel', foip_pushtotalk: 'Push to talk', foip_pushtotalk_proximity: 'Talk nearby', foip_viewownplayer: 'Look at yourself',
  headtrack_enabled: 'Head tracking', headtrack_recenter_device: 'Recenter head tracker', hmd_recenter: 'Recenter VR', hmd_theater_mode_toggle: 'VR theater mode', hmd_toggle: 'VR on/off',
  v_eject: 'Eject', v_emergency_exit: 'Emergency exit', v_self_destruct: 'Self destruct', v_flightready: 'Flight ready',
  v_atc_request: 'Request landing', v_atc_loading_area_request: 'Request loading area', v_toggle_docking_request: 'Request docking', v_target_hail: 'Hail target',
  v_toggle_landing_system: 'Landing gear', v_deploy_landing_system: 'Gear down', v_retract_landing_system: 'Gear up',
  v_toggle_qdrive_engagement: 'Quantum drive', v_invoke_ping: 'Radar ping', v_scanning_trigger_scan: 'Scan',
  v_enter_remote_turret_1: 'Remote turret 1', v_enter_remote_turret_2: 'Remote turret 2', v_enter_remote_turret_3: 'Remote turret 3', emote_atease: 'At ease',
  v_inc_scan_focus_level: 'Scan focus up', v_dec_scan_focus_level: 'Scan focus down',
  v_operator_mode_cycle_forward: 'Next operator mode', v_operator_mode_cycle_back: 'Previous operator mode',
  v_set_flight_mode: 'Flight', v_set_guns_mode: 'Guns', v_set_mining_mode: 'Mining', v_set_quantum_mode: 'Quantum', v_set_refuel_mode: 'Refuel', v_set_salvage_mode: 'Salvage', v_set_scan_mode: 'Scanning',
  v_master_mode_cycle: 'Switch SCM/NAV', v_master_mode_set_nav: 'NAV mode', v_master_mode_set_scm: 'SCM mode',
  v_power_toggle: 'All power', v_power_set_on: 'All power on', v_power_set_off: 'All power off',
  v_power_toggle_shields: 'Shield power', v_power_toggle_thrusters: 'Engine power', v_power_toggle_weapons: 'Weapon power',
  v_toggle_all_doors: 'Doors', v_open_all_doors: 'Open doors', v_close_all_doors: 'Close doors', v_lock_all_doors: 'Lock doors', v_unlock_all_doors: 'Unlock doors', v_toggle_all_doorlocks: 'Door locks',
  v_lock_all_ports: 'Lock ports', v_unlock_all_ports: 'Unlock ports', v_toggle_all_portlocks: 'Port locks',
  v_ifcs_reset_gmeter_max: 'Reset peak G', v_ifcs_toggle_esp: 'ESP', v_ifcs_toggle_gforce_safety: 'G-safe', v_ifcs_throttle_swap_mode: 'Cruise control',
  v_ifcs_speed_limiter_up: 'Limiter up', v_ifcs_speed_limiter_down: 'Limiter down', v_ifcs_vector_decoupling_toggle: 'Coupled/decoupled',
  v_light_amplification_toggle: 'Night vision', v_mining_use_consumable1: 'Mining gadget 1', v_mining_use_consumable2: 'Mining gadget 2', v_mining_use_consumable3: 'Mining gadget 3',
  v_mining_use_permanent_modifier: 'Use permanent modifier', v_jettison_volatile_cargo: 'Jettison volatile cargo', v_toggle_mining_laser_type: 'Mining laser type',
};
export const actionLabel = n => ACT[n] || humanize(n.replace(/^(v_ifcs_|v_weapon_|v_|emote_)/, '').replace(/_toggle$/, ''));
export const CATEGORY = {
  lights_controller: 'Lights', player: 'You', player_choice: 'You', player_emotes: 'Emotes', player_input_optical_tracking: 'Voice, head tracking and VR',
  seat_general: 'Seat, doors and modes', spaceship_docking: 'Docking', spaceship_general: 'Ship', spaceship_mining: 'Mining', spaceship_movement: 'Flight',
  spaceship_power: 'Power', spaceship_quantum: 'Quantum', spaceship_radar: 'Radar', spaceship_salvage: 'Salvage', spaceship_scanning: 'Scanning',
  spaceship_target_hailing: 'Hailing', spaceship_weapons: 'Weapon settings',
};
// Hard to undo: these need a long press. Same set that StarDeck guards.
export const GUARDED = new Set(['v_eject', 'v_emergency_exit', 'v_self_destruct', 'v_open_all_doors', 'v_mining_use_permanent_modifier', 'v_jettison_volatile_cargo']);

// ---------------------------------------------------------------- what the player is doing, and alerts

export function contextOf(f) {
  const s = f.actor?.state, op = s?.operator_mode, q = f.vehicle?.state?.quantum_travel?.state;
  if (f.game?.state === 'FRONT_END' || !s) return 'menu';
  if (q === 'TRAVELING' || q === 'ALIGNING') return 'quantum';
  if (f.turret || s.crew_role === 'GUNNER' || op === 'TURRET') return 'turret';
  const m = { COMBAT: 'combat', MISSILE: 'missile', MINING: 'mining', SALVAGE: 'salvage', SCANNING: 'scanning', REFUEL: 'refuel', QUANTUM_NAVIGATION: 'quantum' }[op];
  if (m && s.locomotion === 'SEATED') return m;
  if (s.crew_role === 'PILOT') return 'pilot';
  if (s.locomotion === 'SEATED') return 'crew';
  if (s.locomotion === 'EVA') return 'eva';
  return s.locomotion === 'ON_FOOT' ? 'foot' : '';
}

export function alertTrue(a, f, fields, units) {
  const fd = fields.get(a.field); if (!fd || !f) return false;
  const raw = fd.get(f); if (raw === undefined || raw === null) return false;
  if (a.op === 'is' || a.op === 'isnot') {
    const s = typeof raw === 'object' ? (!raw.enabled ? 'UNAVAILABLE' : raw.active ? 'ON' : 'OFF') : typeof raw === 'boolean' ? (raw ? 'ON' : 'OFF') : String(raw);
    const hit = fd.kind === 'ann' ? s.startsWith(String(a.value)) : s.toLowerCase() === String(a.value).toLowerCase();
    return a.op === 'is' ? hit : !hit;
  }
  const v = scalar(fd, raw, units); if (v === undefined || a.value === '' || a.value === null) return false;
  return a.op === 'below' ? v < Number(a.value) : v > Number(a.value);
}
