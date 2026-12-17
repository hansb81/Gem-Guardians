// 가이드 스텝 머신(docs/guide.md 1장) - config/guide.json의 guides[id].steps를 순서대로. 브라우저 API 없음(테스트는 Node).
// 화면(딤·구멍·말풍선·손가락)은 src/render/guideRenderer.js가 이 객체 상태만 읽어 그린다. 시간은 update(dtMs)로만 흐른다.
// 끝나면 finished = true, result = 'done' | 'skip' | 'later' - 저장·지표는 main.js가 한다.
export class Guide {
  // conds = { 이름: () => bool } - 스텝 skipIf가 이 이름이면 들어갈 때 물어 true면 건너뛴다(skipN개, 기본 1).
  // conds.noServer가 true면 requiresServer 스텝도 건너뛴다(itch·스테이징).
  // from = 시작 스텝 id(미뤄 둔 가이드의 마을 파트 = guides[id].villageFrom). vars = 문구 {자리} 값(main.js가 채운다).
  constructor(cfg, id, conds = {}, from = null) {
    this.cfg = cfg;
    this.id = id;
    this.conds = conds;
    this.steps = cfg.guides[id].steps;
    this.finished = false;
    this.result = null;
    this.blocked = 0; // tap 스텝에서 구멍 밖을 누른 횟수 - 렌더가 바뀌면 손가락을 한 번 크게.
    this.vars = {};
    this._enter(from ? Math.max(0, this.steps.findIndex((s) => s.id === from)) : 0);
  }

  get step() {
    return this.finished ? null : this.steps[this.index];
  }

  _enter(i) {
    // requiresServer = 서버 기능 안내 스텝 - 서버 없는 빌드(conds.noServer)면 그 스텝 하나를 건너뛴다.
    for (let s = this.steps[i]; s; s = this.steps[i]) {
      if (s.requiresServer && this.conds.noServer?.()) i += 1;
      else if (s.skipIf && this.conds[s.skipIf]?.()) i += s.skipN ?? 1;
      else break;
    }
    this.index = i;
    this.stepMs = 0;
    this.textMs = 0;
    this.revealed = false;
    if (i >= this.steps.length) this._end('done');
  }

  _end(result) {
    this.finished = true;
    this.result = result;
  }

  update(dtMs) {
    this.stepMs += dtMs;
    this.textMs += dtMs;
  }

  // 원래 화면에서 일어난 일(팝업 열림 등). 지금 tap·wait 스텝이 기다리는 이벤트면 다음.
  onEvent(name) {
    const s = this.step;
    if ((s?.type === 'tap' || s?.type === 'wait') && s.event === name) this._enter(this.index + 1);
  }

  // 화면 탭. inHole = 구멍(대상) 안, textLength = 지금 본문 글자 수(타자 중이면 전체 표시).
  // 'pass' = 원래 핸들러로 넘김, 'next' = 다음 스텝, 'block' = 삼킴. 나타난 뒤 inputDelayMs 동안은 전부 삼킨다(tutorial.js와 같은 규칙).
  tapAt(inHole, textLength = 0) {
    const s = this.step;
    if (!s || this.stepMs < (this.cfg.inputDelayMs ?? 400)) return 'block';
    if (s.type === 'tap') {
      if (inHole) return 'pass';
      this.blocked++;
    }
    if (!this.revealed && this.textMs < textLength * (this.cfg.typeMsPerChar ?? 30)) {
      this.revealed = true;
      return 'block';
    }
    if (s.type !== 'info') return 'block';
    this._enter(this.index + 1);
    return 'next';
  }

  // choice 스텝 버튼: 0 = 주(다음), 1 = 보조(나중에 - 가이드 보류).
  choose(i) {
    if (this.step?.type !== 'choice') return null;
    if (i === 1) {
      this._end('later');
      return 'later';
    }
    this._enter(this.index + 1);
    return 'next';
  }

  skip() {
    if (!this.finished) this._end('skip');
  }
}
