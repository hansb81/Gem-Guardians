// 데스크탑 스트립 모드 일시정지 규칙(docs/desktop.md 2장, D2). 시각·입력만 받는 순수 상태 - main.js가 매 프레임 tick.
// 일시정지 = 게임 시간(층 타이머·버프·쿨다운)이 멈춘다. 풀리는 길은 퍼즐 입력 하나뿐("퍼즐을 누르면 계속").
//   접기(젬 탭) / 창 숨김 / 세로 모드 / 입력 없이 idleSec초 -> 일시정지. 펴기는 풀지 않는다.
export class StripPause {
  constructor(idleSec) {
    this.idleMs = idleSec * 1000;
    this.paused = false;
    this.reason = null; // 'collapse' | 'hide' | 'portrait' | 'idle'
    this._lastInputMs = null;
  }

  // 스트립 전투를 시작할 때(입장) - 시계를 지금부터.
  start(nowMs) {
    this.paused = false;
    this.reason = null;
    this._lastInputMs = nowMs;
  }

  pause(reason) {
    if (this.paused) return;
    this.paused = true;
    this.reason = reason;
  }

  // 퍼즐(보드) 입력 - 멈춰 있으면 재개, 아니면 20초 시계만 다시.
  input(nowMs) {
    this.paused = false;
    this.reason = null;
    this._lastInputMs = nowMs;
  }

  // active = 지금 입력 시계를 세는 중인지(스트립 전투, 패널 펴짐, 팝업 없음). 팝업이 떠 있는 동안은 세지 않는다.
  tick(nowMs, active) {
    if (this.paused) return;
    if (!active || this._lastInputMs == null) {
      this._lastInputMs = nowMs;
      return;
    }
    if (nowMs - this._lastInputMs >= this.idleMs) this.pause('idle');
  }
}
