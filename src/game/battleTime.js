// 전투 연출 시간(docs/playtest-2026-12.md B-2·4·5) - 처치 히트스톱, 마지막 처치 슬로모션, 보스 등장 감속.
// 전투 dt 배율(scale)과 전투 그리기 시계 지연(lagMs, 사망 연출 등이 렌더 시각으로 돌아서)만 정한다. 퍼즐·입력은 그대로.
// 경쟁 모드(comp)는 끈다: 입력 기록 시각(comp.t)이 전투 시계라 전투만 늦추면 퍼즐과 같은 tick으로 다시 돌리는 검증과 어긋난다.
// cfg = effects.json battleTime. 시간은 전부 실제 ms.
export class BattleTime {
  constructor() {
    this.lagMs = 0; // 전투 그리기 시계 = now - lagMs. 그리기 쪽 절대 시각이 어긋나지 않게 줄이지 않는다.
    this.stopMs = 0;
    this.slowMs = 0;
    this.slowMul = 1;
    this.flashMs = 0; // 보스층 마지막 처치 흰 번쩍 남은 시간
    this._bs = null;
  }

  get scale() {
    return this.stopMs > 0 ? 0 : this.slowMs > 0 ? this.slowMul : 1;
  }

  // 마지막 처치 연출 중(승리 팝업을 이 뒤에 띄운다).
  get busy() {
    return this.stopMs > 0 || this.slowMs > 0;
  }

  // 전투 update 전에 - 이번 프레임 배율을 돌려주고 타이머를 줄인다.
  step(realMs) {
    const s = this.scale;
    this.lagMs += realMs * (1 - s);
    this.stopMs = Math.max(0, this.stopMs - realMs);
    if (s !== 0) this.slowMs = Math.max(0, this.slowMs - realMs);
    this.flashMs = Math.max(0, this.flashMs - realMs);
    return s;
  }

  _slow(mul, ms) {
    if (this.slowMs <= 0 || mul <= this.slowMul) this.slowMul = mul;
    this.slowMs = Math.max(this.slowMs, ms);
  }

  // 전투 update 뒤에 - 새 처치·클리어·보스 등장을 본다. 반환 = 이번에 보스 배너를 띄울지(층마다 1번).
  observe(bs, cfg, { calm = false, comp = false } = {}) {
    if (bs !== this._bs) {
      this._bs = bs;
      this._seen = new WeakSet();
      this._prevStatus = bs.status;
      this._boss = false; // 보스가 나온 층
      this._bossShown = false;
      this.stopMs = this.slowMs = this.flashMs = 0;
    }
    let bossIntro = false;
    if (!this._bossShown && bs.enemies.some((e) => e.rank === 'boss' && e.state === 'alive')) {
      this._bossShown = this._boss = bossIntro = true;
      if (!comp) this._slow(cfg.bossIntro.mul, cfg.bossIntro.ms);
    }
    for (const e of bs.events) {
      if (e.type !== 'enemyDie' || this._seen.has(e)) continue;
      this._seen.add(e);
      if (e.rank === 'boss') this._boss = true;
      if (!comp && !calm) this.stopMs = Math.max(this.stopMs, cfg.killStop[e.rank] ?? 0); // 겹치면 max
    }
    if (!comp && this._prevStatus === 'active' && bs.status === 'cleared') {
      const k = cfg.lastKill;
      this._slow(k.mul, this._boss ? k.bossMs : k.ms);
      if (this._boss && !calm) this.flashMs = k.flashMs;
    }
    this._prevStatus = bs.status;
    return bossIntro;
  }
}
