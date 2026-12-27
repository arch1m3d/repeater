// Colour sets, ready-made instruments, and the layout a new user starts with.

export const THEMES = {
  holo: { name: 'Hologram', bg: '#040910', panel: '#0a1622', raised: '#10283a', line: '#1f5470', text: '#e4f5ff', dim: '#86adc2', accent: '#4bd3ff', good: '#58efc0', target: '#cf9bff', warn: '#ffb73a', bad: '#ff5d52' },
  ember: { name: 'Ember', bg: '#0c0704', panel: '#1a100a', raised: '#332012', line: '#74451c', text: '#fff0dd', dim: '#c79f78', accent: '#ff9d3c', good: '#a5e06a', target: '#6fd6ff', warn: '#ffd84a', bad: '#ff5747' },
  viper: { name: 'Viper', bg: '#030a06', panel: '#0a1a11', raised: '#12301f', line: '#24643f', text: '#e2ffec', dim: '#84b898', accent: '#4dfa93', good: '#4dfa93', target: '#6cd4ff', warn: '#ffc53d', bad: '#ff6152' },
  ion: { name: 'Ion', bg: '#07090d', panel: '#12161d', raised: '#222936', line: '#4c586c', text: '#ffffff', dim: '#a3b0c2', accent: '#c9deff', good: '#7ff0cf', target: '#ffa8e0', warn: '#ffc65c', bad: '#ff6a66' },
  deck: { name: 'Flight deck', bg: '#142629', panel: '#1d3539', raised: '#29474c', line: '#3a5a60', text: '#f1f3ea', dim: '#a9bdb9', accent: '#74cfe2', good: '#86d47a', target: '#eb95d5', warn: '#f5b642', bad: '#ff7461' },
  night: { name: 'Night', bg: '#000000', panel: '#0d0906', raised: '#21160c', line: '#3a2714', text: '#f0a04b', dim: '#b0742f', accent: '#ffc27a', good: '#d6a03c', target: '#e0868c', warn: '#ffd24a', bad: '#ff5340' },
  graphite: { name: 'Graphite', bg: '#1b1c1f', panel: '#27292d', raised: '#363a40', line: '#4b5058', text: '#f4f4f2', dim: '#b0b4ba', accent: '#8fb8ff', good: '#83d19a', target: '#e39be6', warn: '#f2bd4b', bad: '#ff7a6b' },
  rust: { name: 'Salvage', bg: '#271c17', panel: '#382a23', raised: '#4d3b31', line: '#6a5244', text: '#f7ecdf', dim: '#c9b3a0', accent: '#8ed1c6', good: '#a9cf73', target: '#ee9fc0', warn: '#f7b93e', bad: '#ff7a5c' },
  day: { name: 'Daylight', bg: '#c9cec6', panel: '#e9ebe4', raised: '#d6dad1', line: '#a9b1a7', text: '#14201e', dim: '#4b5955', accent: '#00617a', good: '#1c6e2a', target: '#96217f', warn: '#8a5000', bad: '#b8241a' },
};
export const COLOR_NAMES = { bg: 'Background', panel: 'Panel', raised: 'Raised parts', line: 'Lines', text: 'Text', dim: 'Quiet text', accent: 'Accent', good: 'On, normal', target: 'Destination', warn: 'Caution', bad: 'Warning' };

const FI = 'vehicle.state.flight.instruments.', FS = 'vehicle.state.flight.settings.', V = 'vehicle.state.', P = V + 'power.', A = V + 'annunciators.', DB = 'game.debug.', C = 'weapons.settings.', S = 'actor.state.';
const b = (action, o = {}) => ({ action, ...o });
const ANN = ['pwr', 'wpn', 'thr', 'shld', 'cool', 'qdrv', 'radr', 'prox', 'hit', 'misl'].map(x => A + x);
const IFCS = ['ifcs_coupled', 'ifcs_esp', 'ifcs_g_safe', 'ifcs_gravity_compensation', 'ifcs_wind_compensation', 'ifcs_stability', 'ifcs_proximity_assist', 'ifcs_proximity_assist_landing', 'ifcs_speed_limiter', 'ifcs_cruise_mode', 'ifcs_command_behaviour', 'ifcs_core'].map(x => FS + x);
const EMOTES = ['agree', 'angry', 'atease', 'attention', 'blah', 'bored', 'bow', 'burp', 'cheer', 'chicken', 'clap', 'come', 'cry', 'dance', 'disagree', 'failure', 'flex', 'flirt', 'gasp', 'gloat', 'greet', 'laugh', 'launch', 'point', 'rude', 'salute', 'sit', 'sleep', 'smell', 'taunt', 'threaten', 'wait', 'wave', 'whistle'].map(x => b('emote_' + x));
const FF = ['angular', 'linear'].flatMap(k => ['x', 'y', 'z'].flatMap(a => [`force_feedback.${k}.${a}.resistance`, `force_feedback.${k}.${a}.damping`])).concat('force_feedback.gunfire', 'force_feedback.stick_shaker');
const M = S + 'operator_mode';

export const PRESETS = {
  Flight: [
    ['Flight display', 'flight', 12, 9, {}, 'Speed, altitude, heading and climb angle'],
    ['G force', 'radial', 5, 5, { field: FI + 'g_meter' }, 'Current and peak G'],
    ['Speed', 'readout', 5, 3, { field: FI + 'speed' }, 'One large number'],
    ['Fuel and boost', 'bars', 6, 3, { fields: [FI + 'hydrogen_fuel', FI + 'quantum_fuel', FI + 'boost.reserves'] }, 'Hydrogen, quantum fuel, boost reserve'],
    ['Flight assist', 'lamps', 12, 3, { fields: IFCS }, 'All 12 IFCS settings, press to switch'],
    ['HUD options', 'lamps', 8, 2, { fields: ['advanced_hud_enabled_scm', 'advanced_hud_enabled_nav', 'advanced_hud_labels', 'course_prediction', 'ifcs_spacebreak_enables_boost', 'ifcs_g_safe_disabled_by_boost'].map(x => FS + x) }, 'What the cockpit HUD shows'],
    ['Flight recorder', 'strips', 12, 6, { fields: [FI + 'speed', FI + 'altitude', FI + 'g_meter'], span: 120, auto: true }, 'Speed, altitude and G over time'],
  ],
  Ship: [
    ['Ship controls', 'lamps', 5, 6, { fields: [V + 'flight.state.gear', V + 'lights_enabled', V + 'flight.state.vtol', V + 'doors.open_state', V + 'doors.lock_state', FS + 'flight_light_amplification'] }, 'Gear, lights, VTOL, doors, night vision'],
    ['Warning lamps', 'lamps', 12, 2, { fields: ANN, words: false, cols: 10 }, 'The ten cockpit warning lamps'],
    ['Power', 'lamps', 6, 4, { fields: ['powerplants', 'engines', 'weapons', 'shield_generators', 'shield_emitters', 'coolers', 'sensors', 'life_support', 'gravity_generators'].map(x => P + x) }, 'Nine power groups'],
    ['Master mode', 'mode', 5, 3, {}, 'SCM, NAV and spool state'],
    ['Ship details', 'list', 6, 4, { fields: [V + 'name', V + 'manufacturer', V + 'type', V + 'class_name', V + 'flight.state.is_landed', V + 'flight.state.transformation'] }, 'Name, maker, class'],
    ['Ship requests', 'pad', 6, 3, { buttons: [b('v_flightready'), b('v_atc_request'), b('v_atc_loading_area_request'), b('v_toggle_docking_request')] }, 'Flight ready, landing, docking'],
  ],
  Combat: [
    ['Shields and hull', 'shields', 6, 6, {}, 'Each shield face around the hull'],
    ['Weapons', 'weapons', 8, 5, {}, 'Every gun and what is ready'],
    ['Weapon settings', 'lamps', 8, 3, { fields: ['gimbals_locked', 'staggered_fire', 'precision_lines', 'use_single_pips', 'use_lag_pips', 'use_fading_pips', 'magnified_ui', 'fallback_convergence_distance'].map(x => C + x) }, 'Gimbals, pips and fire mode'],
    ['Decoys', 'readout', 3, 3, { field: 'x.decoys', lowWarn: 12, lowBad: 4 }, 'Decoys left'],
    ['Noise', 'readout', 3, 3, { field: 'x.noise', lowWarn: 2, lowBad: 1 }, 'Noise left'],
    ['Force feedback', 'bars', 7, 7, { fields: FF }, 'Not sent by the game yet in 5.0'],
  ],
  Travel: [
    ['Quantum travel', 'quantum', 9, 6, {}, 'Destination, arrival, spool'],
    ['Location and law', 'place', 9, 4, {}, 'Where you are and who polices it'],
    ['Tracked contract', 'contract', 9, 5, {}, 'Objective, progress and time left'],
    ['Quantum drive button', 'pad', 4, 2, { buttons: [b('v_toggle_qdrive_engagement', { lit: V + 'quantum_travel.state', is: 'TRAVELING' })] }, 'Engage the drive'],
  ],
  You: [
    ['Vitals', 'bars', 7, 5, { fields: ['health', 'oxygen', 'hunger', 'thirst', 'body_temperature'].map(x => 'actor.vitals.' + x) }, 'Health, oxygen, food, water, temperature'],
    ['Heart rate', 'strips', 10, 5, { fields: ['actor.vitals.heart_rate'], span: 120 }, 'Beats per minute over time'],
    ['Surroundings', 'list', 6, 5, { fields: ['actor.environment.breathable_atmosphere', 'actor.environment.external_temperature', 'actor.vitals.pressure', 'actor.vitals.gravity', 'actor.environment.ambient_radiation_rate'] }, 'Air, temperature, pressure, radiation'],
    ['Player', 'list', 6, 5, { fields: [S + 'player_name', S + 'uec_balance', S + 'crime_stat', S + 'locomotion', S + 'crew_role', S + 'seat_name', 'actor.vitals.intoxication_level'] }, 'Name, balance, CrimeStat, role'],
    ['Suit and tools', 'pad', 7, 3, { buttons: [b('mobiglas'), b('v_starmap'), b('pc_pit_inventory'), b('toggleEquipHelmet'), b('toggle_flashlight'), b('visor_wipe')] }, 'mobiGlas, map, inventory, helmet'],
    ['Emotes', 'pad', 10, 7, { buttons: EMOTES }, 'All 34 emotes'],
    ['Event log', 'log', 6, 5, {}, 'Seats, deaths and spawns'],
  ],
  'Work and crew': [
    ['Operator modes', 'pad', 8, 3, { buttons: [b('v_set_flight_mode', { lit: M, is: 'FLIGHT' }), b('v_set_guns_mode', { lit: M, is: 'COMBAT' }), b('v_set_quantum_mode', { lit: M, is: 'QUANTUM_NAVIGATION' }), b('v_set_scan_mode', { lit: M, is: 'SCANNING' }), b('v_set_mining_mode', { lit: M, is: 'MINING' }), b('v_set_salvage_mode', { lit: M, is: 'SALVAGE' }), b('v_set_refuel_mode', { lit: M, is: 'REFUEL' })] }, 'Lit by the mode you are in'],
    ['Mining', 'pad', 8, 3, { buttons: [b('v_toggle_mining_laser_type'), b('v_mining_use_consumable1'), b('v_mining_use_consumable2'), b('v_mining_use_consumable3'), b('v_mining_use_permanent_modifier'), b('v_jettison_volatile_cargo')] }, 'Laser type, gadgets, jettison'],
    ['Salvage', 'pad', 9, 5, { buttons: ['v_salvage_focus_all_heads', 'v_salvage_focus_left', 'v_salvage_focus_right', 'v_salvage_focus_fracture', 'v_salvage_focus_disintegrate', 'v_salvage_cycle_modifiers_focused', 'v_salvage_cycle_modifiers_left', 'v_salvage_cycle_modifiers_right', 'v_salvage_cycle_modifiers_structural', 'v_salvage_increase_beam_spacing', 'v_salvage_decrease_beam_spacing', 'v_salvage_toggle_beam_spacing_axis', 'v_salvage_toggle_gimbal_mode', 'v_salvage_reset_gimbal'].map(x => b(x)) }, 'Heads, modifiers, beam spacing'],
    ['Scanning', 'pad', 6, 3, { buttons: [b('v_scanning_trigger_scan', { hold: 1500 }), b('v_invoke_ping', { hold: 1500 }), b('v_inc_scan_focus_level'), b('v_dec_scan_focus_level')] }, 'Scan, ping, focus'],
    ['Doors and turrets', 'pad', 8, 4, { buttons: ['v_open_all_doors', 'v_close_all_doors', 'v_lock_all_doors', 'v_unlock_all_doors', 'v_lock_all_ports', 'v_unlock_all_ports', 'v_enter_remote_turret_1', 'v_enter_remote_turret_2', 'v_enter_remote_turret_3'].map(x => b(x)) }, 'Doors, ports, remote turrets'],
    ['Emergency', 'pad', 6, 2, { buttons: [b('v_eject'), b('v_emergency_exit'), b('v_self_destruct')] }, 'Long press only'],
    ['Voice and view', 'pad', 8, 3, { buttons: ['foip_cyclechannel', 'headtrack_enabled', 'headtrack_recenter_device', 'hmd_toggle', 'hmd_recenter', 'hmd_theater_mode_toggle'].map(x => b(x)) }, 'Head tracking, VR, voice channel'],
  ],
  System: [
    ['Performance', 'strips', 12, 7, { fields: [DB + 'fps', DB + 'frame_time_ms', DB + 'network.ping_ms', DB + 'server.fps'], span: 120 }, 'FPS, frame time, ping, server FPS'],
    ['Frame times', 'list', 6, 6, { fields: [DB + 'fps', DB + 'frame_time_ms', DB + 'main_thread_ms', DB + 'render_thread_ms', DB + 'gpu_ms', 'x.vram', DB + 'vram.used_mb', DB + 'vram.budget_mb'] }, 'CPU, GPU and video memory'],
    ['Server', 'list', 6, 7, { fields: [DB + 'shard_name', DB + 'server.fps', DB + 'server.min_frame_time_ms', DB + 'server.max_frame_time_ms', DB + 'server.hitch_count', DB + 'network.ping_ms', DB + 'network.packet_loss_percent', DB + 'network.bits_per_second_in', DB + 'network.bits_per_second_out'] }, 'Shard, server and network'],
    ['Session', 'list', 6, 4, { fields: ['game.state', 'game.menu_open', 'game.game_mode', 'header.game_time_unix_ms', DB + 'universe_time_unix_ms'] }, 'Game state and clocks'],
    ['All data', 'raw', 12, 10, {}, 'Every field, live, exactly as sent'],
  ],
  'Build your own': [
    ['Number or text', 'readout', 4, 3, { field: FI + 'speed' }, 'Any single field'],
    ['Dial', 'radial', 5, 5, { field: 'actor.vitals.heart_rate' }, 'Any number on a scale'],
    ['Bars', 'bars', 6, 4, { fields: [] }, 'Any numbers side by side'],
    ['Strip chart', 'strips', 10, 5, { fields: [] }, 'Any numbers over time'],
    ['List of values', 'list', 6, 5, { fields: [] }, 'Any fields as rows'],
    ['Lamps and switches', 'lamps', 6, 4, { fields: [] }, 'Any on/off or state field'],
    ['Buttons', 'pad', 6, 3, { buttons: [] }, 'Any actions the game accepts'],
    ['Clock', 'clock', 4, 2, {}, 'Your time, UTC or in-game'],
    ['Note', 'note', 6, 3, { text: '' }, 'Your own text'],
  ],
};
const find = n => { for (const g of Object.values(PRESETS)) for (const p of g) if (p[0] === n) return p; throw new Error(n); };
let id = 0;
const put = (name, x, y, w, h, o, more) => { const p = find(name); return { id: 'd' + ++id, type: p[1], title: p[0], x, y, w, h, opts: { ...structuredClone(p[4]), ...o }, ...more }; };

export const CONTEXTS = { pilot: 'Flying', combat: 'Guns mode', missile: 'Missile mode', quantum: 'Quantum travel', turret: 'In a turret', crew: 'In a crew seat', mining: 'Mining', salvage: 'Salvaging', scanning: 'Scanning', refuel: 'Refuelling', foot: 'On foot', eva: 'In EVA', menu: 'In the main menu' };

export function defaultLayout() {
  id = 0;
  return {
    v: 2, style: 'holo', theme: { base: 'holo', over: {} }, units: {}, textScale: 1, gap: 4,
    alerts: [
      { id: 'a1', on: true, field: A + 'misl', op: 'is', value: 'MAJOR', text: 'Missile incoming', level: 'bad', sound: true, full: true },
      { id: 'a2', on: true, field: 'actor.vitals.oxygen', op: 'below', value: 30, text: 'Oxygen low', level: 'bad', sound: true, full: false },
      { id: 'a3', on: true, field: V + 'health', op: 'below', value: 40, text: 'Hull badly damaged', level: 'bad', sound: false },
      { id: 'a4', on: true, field: FI + 'hydrogen_fuel', op: 'below', value: 15, text: 'Hydrogen fuel low', level: 'warn', sound: false },
      { id: 'a5', on: true, field: 'x.contractleft', op: 'below', value: 120, text: 'Contract runs out in under 2 minutes', level: 'warn', sound: false },
    ],
    pages: [
      { id: 'flight', name: 'Flight', rows: 14, when: ['pilot', 'crew', 'scanning', 'refuel'], widgets: [
        put('Flight display', 0, 0, 13, 9), put('Shields and hull', 13, 0, 6, 6), put('Master mode', 19, 0, 5, 3), put('Ship controls', 19, 3, 5, 6), put('Fuel and boost', 13, 6, 6, 3),
        put('Warning lamps', 0, 9, 13, 2), put('Flight assist', 0, 11, 13, 3, { cols: 6 }), put('Ship requests', 13, 9, 6, 5), put('G force', 19, 9, 5, 5)] },
      { id: 'combat', name: 'Combat', rows: 14, when: ['combat', 'missile', 'turret'], widgets: [
        put('Shields and hull', 0, 0, 9, 9), put('Weapons', 9, 0, 9, 5), put('Weapon settings', 9, 5, 9, 4), put('Decoys', 18, 0, 3, 3), put('Noise', 21, 0, 3, 3), put('Power', 18, 3, 6, 6),
        put('Warning lamps', 0, 9, 24, 2), put('Flight recorder', 0, 11, 13, 3, { fields: [FI + 'g_meter'], span: 60, auto: false }, { title: 'G force' }), put('Fuel and boost', 13, 11, 6, 3), put('Master mode', 19, 11, 5, 3)] },
      { id: 'travel', name: 'Travel', rows: 14, when: ['quantum'], widgets: [
        put('Quantum travel', 0, 0, 13, 8), put('Location and law', 13, 0, 11, 4), put('Tracked contract', 13, 4, 11, 6), put('Flight recorder', 0, 8, 13, 6, { fields: [FI + 'speed', FI + 'hydrogen_fuel'], span: 300 }), put('Operator modes', 13, 10, 7, 4), put('Quantum drive button', 20, 10, 4, 4, {}, { title: 'Drive' })] },
      { id: 'foot', name: 'On foot', rows: 14, when: ['foot', 'eva'], widgets: [
        put('Vitals', 0, 0, 9, 7), put('Heart rate', 9, 0, 15, 5), put('Surroundings', 0, 7, 9, 7), put('Location and law', 9, 5, 9, 4), put('Player', 18, 5, 6, 9), put('Tracked contract', 9, 9, 9, 5)] },
      { id: 'controls', name: 'Controls', rows: 14, when: [], widgets: [
        put('Suit and tools', 0, 0, 8, 4), put('Operator modes', 8, 0, 8, 4), put('Scanning', 16, 0, 8, 4), put('Doors and turrets', 0, 4, 8, 5), put('Voice and view', 0, 9, 8, 3), put('Emergency', 0, 12, 8, 2), put('Emotes', 8, 4, 16, 10)] },
      { id: 'system', name: 'System', rows: 14, when: ['menu'], widgets: [
        put('Performance', 0, 0, 14, 10), put('Frame times', 14, 0, 5, 7), put('Server', 19, 0, 5, 7), put('Session', 14, 7, 5, 4), put('Event log', 19, 7, 5, 7), put('Clock', 14, 11, 5, 3), put('Ship details', 0, 10, 14, 4)] },
      { id: 'data', name: 'All data', rows: 14, when: [], widgets: [put('All data', 0, 0, 24, 14)] },
    ],
  };
}
