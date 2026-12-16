# APEX 双人协议 v2

手机保留原始扫码和手输地址，加查询参数 v=2，已有本局凭证则带 token。服务端按房间分配 P1/P2。paired 除原有字段带 mode="solo" 或 "duel"；duel 另带 player (1/2)、token (字符串)。重连必须用 paired.room 真实房号与 token，进后台或临时断开时保留，显式退出和房主关闭时清除。凭证只用于对应主机与房间。关闭码 4002 房间已满，4003 请更新应用，4004 已返回大厅，4005 席位已失效。连接失败或超时可回扫码页。主动退出双人发 {"type":"action","action":"quit"} 再关闭。双人复位沿用 reset_car。ping/pong、control 沿用原协议，控制包额外携带 rttMs (整数毫秒，未测到可省略)，触摸按下/松开立即发。

主机用 mode=duel 连接双人房间，向手机发送的 telemetry、haptic 必须带 player，服务端只转发给对应席位。手机上行的 player 由服务端覆盖。双人 telemetry 示例

```json
{"type":"telemetry","player":1,"speedKmh":112,"lap":1,"laps":3,"rank":2,"phase":"racing","countdown":0,"status":"落后 8 m","score":"0 : 0","result":""}
```

phase 为 waiting/countdown/racing/paused/reconnecting/finished/results。status 为直接展示的中文，含等待、倒计时或 GO!、名次差距、断线剩余秒、复位及结算提示。result 为 win/lose/tie/void 或空串。haptic.kind 增加 go、win、lose，沿用 wall_hit、lap_complete。断线暂停 30 秒，前台自动重连，锁屏/切后台不主动弃权。普通断线允许同机重扫，倒计时允许预踩。

## 房间生命周期

- 网页以独立房间 ID 加入，主机握手的 `room_ready.mode` 为 `solo` 或 `duel`。双人连接由服务器分配编号，按原凭证恢复原席位，旧连接失效。网页只接收编号，不接收重连凭证。
- 候场时掉线保留 30 秒，超时网页发 `release` 与 `player` 释放未连接席位。开赛时网页发 `lock_grid`，此后不得把本次累计胜场交给另一部手机。主机离开时关闭手机连接并清理本局凭证。
- 单人沿用原协议，旧版客户端可接入。双人拒绝无 v2 标识的控制器，并通知电脑 `upgrade_required`。主动退出、退到后台和网络中断分别处理。进程被系统终止后无法保证重连凭证仍在。
- 仅在可信局域网使用。房间二维码只含地址及房号，凭证只用于席位恢复。消息通过明文 WebSocket 传输，未提供公网身份认证。

## 计时与公平性

- 主机按接收时间应用输入，计时和车辆物理共用 10 ms 步长。先从同一时刻的两车状态计算接触，再对称分离。按上一步与本步相对终点的位置插值到毫秒，统一比较双方成绩。
- 手机低通系数为 `1 - 0.4^(dt / 0.02)`，dt 单位为秒，首个有效样本按 20 ms 计算。同按刹车和油门只刹停，单独按刹车停止 300 ms 后倒车。
- 首次发车检查手机上报的 RTT，任一超过 150 ms 或两端差值超过 80 ms 时回到候场，恢复后重新倒计时。这里的阈值是局域网初始设定，未对跨网络、芯片和路由器做全面标定。比赛中不按平台或延迟补偿速度。
