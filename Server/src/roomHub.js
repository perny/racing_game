import { randomUUID } from 'node:crypto';
import { WebSocket } from 'ws';

const open = socket => socket?.readyState === WebSocket.OPEN;
const controllerActions = new Set(['reset_car', 'cycle_camera', 'cycle_hud', 'rear_on', 'rear_off']);
function send(socket, payload) {
  if (open(socket)) socket.send(JSON.stringify(payload));
}

function listen(socket, current, receive) {
  socket.on('message', raw => {
    if (!current()) return;
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { return; }
    if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
    if (msg.type === 'ping') {
      send(socket, { type:'pong', clientTs:msg.clientTs, serverTs:Date.now() });
    } else receive(msg);
  });
}

export class RoomHub {
  constructor() {
    this.rooms = new Map();
    this.latestRoomId = 'race-1';
  }

  handleConnection(ws, url) {
    const query = url.searchParams;
    const role = query.get('role') || 'host';
    let id = query.get('room')?.trim();
    if (!id || id === 'latest') {
      id = [...this.rooms.values()].filter(r => open(r.host))
        .sort((a,b) => b.updatedAt-a.updatedAt)[0]?.id || this.latestRoomId;
    }
    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(id)) return ws.close(1008,'Invalid room');
    if (!['host','controller'].includes(role)) return ws.close(1008,'Unknown role');
    ws.on('error', () => {});
    ws.isAlive = true;
    ws.on('pong', () => { ws.isAlive = true; });
    const room = this.rooms.get(id) || {id, host:null, mode:'solo', seats:[]};
    if (role === 'controller' && query.has('token') && room.mode !== 'duel') {
      return ws.close(4005,'Expired seat');
    }
    this.rooms.set(id, room);
    if (role === 'host') this.attachHost(ws, room, query.get('mode') === 'duel' ? 'duel' : 'solo');
    else this.attachController(ws, room, query);
  }

  resetSeats(room) {
    const seats = room.seats;
    room.seats = [];
    room.locked = false;
    for (const seat of seats) seat?.socket?.close(4004,'Lobby');
  }

  attachHost(ws, room, mode) {
    this.latestRoomId = room.id;
    room.host?.close(4000,'Host replaced');
    if (room.mode !== mode || mode === 'duel') this.resetSeats(room);
    room.mode = mode;
    room.host = ws;
    room.updatedAt = Date.now();
    send(ws,{type:'room_ready',room:room.id,mode,controllerConnected:open(room.seats[0]?.socket)});
    send(room.seats[0]?.socket,{type:'host_connected',room:room.id});
    listen(ws, () => room.host === ws, msg => {
      if (mode === 'duel' && msg.type === 'lock_grid') {
        room.locked = true;
        return;
      }
      const index = mode === 'duel' ? msg.player - 1 : 0;
      if (index !== 0 && index !== 1) return;
      const seat = room.seats[index];
      if (msg.type === 'release' && mode === 'duel' && seat && !seat.socket) {
        room.seats[index] = null;
      }
      if (['haptic','telemetry','race_state'].includes(msg.type)) send(seat?.socket,msg);
    });
    ws.on('close', () => {
      if (room.host !== ws) return;
      room.host = null;
      if (mode === 'duel') this.resetSeats(room);
      else send(room.seats[0]?.socket,{type:'host_disconnected',room:room.id});
      if (!room.seats[0]) this.rooms.delete(room.id);
    });
  }

  attachController(ws, room, query) {
    const duel = room.mode === 'duel';
    const token = query.get('token');
    let index = 0;
    if (duel) {
      if (query.get('v') !== '2') {
        send(room.host,{type:'upgrade_required'});
        return ws.close(4003,'Upgrade app');
      }
      if (token) {
        index = room.seats.findIndex(s => s?.token === token);
        if (index < 0) return ws.close(4005,'Expired seat');
      } else {
        index = [0,1].find(i => !room.seats[i]);
        if (index === undefined) return ws.close(4002,'Room full');
      }
    }
    const old = room.seats[index];
    const seat = { socket:ws, token:duel ? token || randomUUID() : undefined };
    room.seats[index] = seat;
    old?.socket?.close(4001,'Controller replaced');
    room.updatedAt = Date.now();
    const player = index + 1;
    // A replaced socket's close handler is ignored. Release its held view before takeover.
    if (old?.rearHeld) send(room.host,{type:'action',action:'rear_off',player});
    send(ws,{type:'paired',room:room.id,hostConnected:open(room.host),mode:room.mode,
      ...(duel ? {player,token:seat.token} : {})});
    send(room.host,{type:'controller_connected',room:room.id,player});
    const current = () => room.seats[index] === seat && seat.socket === ws;
    listen(ws,current,msg => {
      if (msg.type === 'control') {
        if (!Number.isFinite(msg.steer) || Math.abs(msg.steer)>1 ||
            ![0,1].includes(msg.throttle) || ![0,1].includes(msg.brake)) return;
      } else if (msg.type === 'action') {
        if (!controllerActions.has(msg.action) && !(duel && msg.action === 'quit')) return;
        if (msg.action === 'rear_on' || msg.action === 'rear_off') seat.rearHeld = msg.action === 'rear_on';
      } else return;
      send(room.host,{...msg,player});
      if (msg.type === 'action' && msg.action === 'quit') {
        seat.token = null;
        ws.close(4004,'Quit');
      }
    });
    ws.on('close', () => {
      if (!current()) return;
      seat.socket = null;
      seat.rearHeld = false;
      if (!duel || (!room.locked && !seat.token)) room.seats[index] = null;
      send(room.host,{type:'controller_disconnected',room:room.id,player});
      if (!room.host && !duel) this.rooms.delete(room.id);
    });
  }

  sweepDeadSockets() {
    for (const room of this.rooms.values()) {
      for (const sock of [room.host, ...room.seats.map(s => s?.socket)]) {
        if (!open(sock)) continue;
        if (!sock.isAlive) { sock.terminate(); continue; }
        sock.isAlive = false;
        try { sock.ping(); } catch { sock.terminate(); }
      }
    }
  }
}
