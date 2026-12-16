import Foundation

func controllerAddress(_ raw: String) -> URL? {
    let trimmed = raw.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !trimmed.isEmpty, !trimmed.contains(where: { $0.isWhitespace }),
          var parts = URLComponents(string: trimmed.contains("://") ? trimmed : "ws://" + trimmed),
          ["ws", "wss"].contains(parts.scheme?.lowercased() ?? ""),
          let host = parts.host, !host.isEmpty,
          parts.user == nil, parts.password == nil, parts.fragment == nil,
          parts.port.map({ (1...65535).contains($0) }) ?? true else { return nil }
    if parts.path.isEmpty || parts.path == "/" { parts.path = "/ws" }
    let items = parts.queryItems ?? []
    let room = items.first { $0.name == "room" }?.value ?? ""
    // Never accept a seat token or a player number from a scanned QR code.
    var query = items.filter { !["role", "v", "room", "token", "player"].contains($0.name) }
    query.append(URLQueryItem(name: "room", value: room.isEmpty ? "latest" : room))
    query.append(URLQueryItem(name: "role", value: "controller"))
    query.append(URLQueryItem(name: "v", value: "2"))
    parts.queryItems = query
    return parts.url
}

/// Keep only the current seat, in memory. A bare host ("latest") may resolve to a different room.
struct DuelSeat {
    let player: Int
    let address: URL
    private let token: String

    init?(address: URL, paired: [String: Any]) {
        guard let player = paired["player"] as? Int, (1...2).contains(player),
              let token = paired["token"] as? String, !token.isEmpty,
              let room = paired["room"] as? String, !room.isEmpty, room != "latest",
              var parts = URLComponents(url: address, resolvingAgainstBaseURL: false) else { return nil }
        var items = (parts.queryItems ?? []).filter { $0.name != "room" && $0.name != "token" }
        items.append(URLQueryItem(name: "room", value: room))
        parts.queryItems = items
        guard let url = parts.url else { return nil }
        self.address = url
        self.token = token
        self.player = player
    }

    func matches(_ url: URL) -> Bool {
        func room(_ endpoint: URL) -> String? {
            URLComponents(url: endpoint, resolvingAgainstBaseURL: false)?
                .queryItems?.first(where: { $0.name == "room" })?.value
        }
        return url.scheme?.lowercased() == address.scheme?.lowercased()
            && url.host?.lowercased() == address.host?.lowercased()
            && url.port == address.port && url.path == address.path && room(url) == room(address)
    }

    var reconnectURL: URL {
        address.appending(queryItems: [URLQueryItem(name: "token", value: token)])
    }
}

struct RaceTelemetry {
    var speed = 0
    var lap = 1
    var laps = 0
    var rank: Int?
    var phase = "waiting"
    var countdown = 0
    var status = "等待比赛开始"
    var score = "0 : 0"
    var result = ""

    mutating func apply(_ msg: [String: Any]) {
        if let kmh = msg["speedKmh"] as? Double, let rounded = Int(exactly: kmh.rounded()) {
            speed = rounded
        }
        laps = max(0, msg["laps"] as? Int ?? laps)
        lap = max(1, msg["lap"] as? Int ?? lap)
        rank = (msg["rank"] as? Int).flatMap { (1...2).contains($0) ? $0 : nil }
        phase = msg["phase"] as? String ?? phase
        countdown = msg["countdown"] as? Int ?? 0
        status = msg["status"] as? String ?? ""
        score = msg["score"] as? String ?? score
        result = msg["result"] as? String ?? ""
    }

    var headline: String? {
        switch phase {
        case "waiting": return "等待中"
        case "countdown": return countdown > 0 ? String(countdown) : "GO!"
        case "paused": return "已暂停"
        case "reconnecting": return "重连中"
        case "finished": return "已冲线"
        case "results":
            switch result {
            case "win": return "胜利"
            case "lose": return "落败"
            case "tie": return "平局"
            case "void": return "本局无效"
            default: return "已冲线"
            }
        default: return nil
        }
    }
}
