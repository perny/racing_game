import { WebSocket } from 'ws';

function safeSend(ws, payload) {
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(typeof payload === 'string' ? payload : JSON.stringify(payload));
  }
}

export class RoomHub {
  constructor() {
    this.rooms = new Map();
    this.latestRoomId = 'race-1';
  }

  getOrCreateRoom(roomId) {
    let room = this.rooms.get(roomId);
    if (!room) {
      room = {
        id: roomId,
        host: null,
        controller: null,
        updatedAt: Date.now(),
      };
      this.rooms.set(roomId, room);
    }
    return room;
  }

  handleConnection(ws, urlObj) {
    const role = urlObj.searchParams.get('role') || 'host';
    const rawRoom = urlObj.searchParams.get('room');
    const roomId =
      !rawRoom || rawRoom === 'latest'
        ? ([...this.rooms.values()].filter(r => r.host?.readyState === WebSocket.OPEN).sort((a,b) => b.updatedAt-a.updatedAt)[0]?.id || this.latestRoomId)
        : rawRoom.trim();

    if (!/^[a-zA-Z0-9_-]{1,64}$/.test(roomId)) { ws.close(1008, 'Invalid room'); return; }
    ws.on('error', () => {});
    ws.isAlive = true;
    ws.on('pong', () => {
      ws.isAlive = true;
    });

    if (role === 'host') {
      this.attachHost(ws, roomId);
    } else if (role === 'controller') {
      this.attachController(ws, roomId);
    } else {
      ws.close(1008, 'Unknown role');
    }
  }

  attachHost(ws, roomId) {
    const room = this.getOrCreateRoom(roomId);
    this.latestRoomId = roomId;

    if (room.host && room.host !== ws && room.host.readyState === WebSocket.OPEN) {
      room.host.close(4000, 'Host replaced');
    }
    room.host = ws;
    room.updatedAt = Date.now();

    const controllerConnected =
      Boolean(room.controller && room.controller.readyState === WebSocket.OPEN);

    safeSend(ws, {
      type: 'room_ready',
      room: roomId,
      controllerConnected,
    });

    ws.on('message', (raw) => {
      if (room.host !== ws) return;
      let msg;
      try {
        msg = JSON.parse(raw.toString());
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      if (msg.type === 'ping') {
        safeSend(ws, { type: 'pong', clientTs: msg.clientTs, serverTs: Date.now() });
        return;
      }

      if (msg.type === 'haptic' || msg.type === 'telemetry' || msg.type === 'race_state') {
        safeSend(room.controller, raw.toString());
      }
    });

    safeSend(room.controller, {type:'host_connected', room:roomId});

    ws.on('close', () => {
      if (room.host === ws) {
        room.host = null;
        safeSend(room.controller, { type: 'host_disconnected', room: roomId });
      }
    });
  }

  attachController(ws, roomId) {
    const room = this.getOrCreateRoom(roomId);
    const prevController = room.controller;
    room.controller = ws;
    room.updatedAt = Date.now();

    if (prevController && prevController !== ws && prevController.readyState === WebSocket.OPEN) {
      prevController.close(4001, 'Controller replaced');
    }

    safeSend(ws, {
      type: 'paired',
      room: roomId,
      hostConnected: Boolean(room.host && room.host.readyState === WebSocket.OPEN),
    });

    safeSend(room.host, {
      type: 'controller_connected',
      room: roomId,
    });

    ws.on('message', (raw) => {
      if (room.controller !== ws) return;
      const text = raw.toString();
      let msg;
      try {
        msg = JSON.parse(text);
      } catch {
        return;
      }

      if (!msg || typeof msg !== 'object' || Array.isArray(msg)) return;
      if (msg.type === 'ping') {
        safeSend(ws, { type: 'pong', clientTs: msg.clientTs, serverTs: Date.now() });
        return;
      }

      if (msg.type === 'control' && (!Number.isFinite(msg.steer) || Math.abs(msg.steer) > 1 || ![0,1].includes(msg.throttle) || ![0,1].includes(msg.brake))) return;
      if (msg.type === 'control' || (msg.type === 'action' && msg.action === 'reset_car')) {
        safeSend(room.host, text);
      }
    });

    ws.on('close', () => {
      if (room.controller === ws) {
        room.controller = null;
        safeSend(room.host, {
          type: 'controller_disconnected',
          room: roomId,
        });
      }
    });
  }

  sweepDeadSockets() {
    for (const room of this.rooms.values()) {
      for (const sock of [room.host, room.controller]) {
        if (!sock) continue;
        if (sock.isAlive === false) {
          sock.terminate();
          continue;
        }
        sock.isAlive = false;
        try {
          sock.ping();
        } catch {
          sock.terminate();
        }
      }
    }
  }
}
