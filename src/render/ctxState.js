// 화면 ctx의 변환·글꼴을 JS에서 따라간다(GC 줄이기). 매 프레임 수십 번 부르던 ctx.getTransform()은 DOMMatrix를,
// ctx.font = 같은 값 재설정은 글꼴 문자열 해석을 매번 새로 만들어 Major GC가 1초에 1번꼴로 돌았다(12-13 측정).
// trackCtxState(ctx) 뒤로는 ctx._tf = [a, b, c, d, e, f](지금 변환, 읽기만)이고, 같은 글꼴을 다시 넣으면 건너뛴다.
// save/restore 스택도 같이 따라간다. 캔버스 크기 변경·컨텍스트 복원으로 브라우저 상태가 초기화되면 resetCtxState로 맞춘다
// (CanvasRenderer.resize가 부른다). 화면 ctx 하나에만 쓴다 - 오프스크린 ctx는 그대로.
const P = typeof CanvasRenderingContext2D !== 'undefined' ? CanvasRenderingContext2D.prototype : null;
const FONT = P && Object.getOwnPropertyDescriptor(P, 'font');

export function trackCtxState(ctx) {
  if (!P || ctx._tf) return;
  const tf = (ctx._tf = [1, 0, 0, 1, 0, 0]);
  const stack = []; // 깊이마다 [a, b, c, d, e, f, font] - 배열은 재사용
  let depth = 0;
  let font = FONT.get.call(ctx);
  const set = (a, b, c, d, e, f) => {
    tf[0] = a; tf[1] = b; tf[2] = c; tf[3] = d; tf[4] = e; tf[5] = f;
  };
  const mul = (a, b, c, d, e, f) =>
    set(tf[0] * a + tf[2] * b, tf[1] * a + tf[3] * b, tf[0] * c + tf[2] * d, tf[1] * c + tf[3] * d, tf[0] * e + tf[2] * f + tf[4], tf[1] * e + tf[3] * f + tf[5]);

  ctx.save = () => {
    const s = (stack[depth++] ??= new Array(7));
    for (let i = 0; i < 6; i++) s[i] = tf[i];
    s[6] = font;
    P.save.call(ctx);
  };
  ctx.restore = () => {
    P.restore.call(ctx);
    if (depth === 0) return;
    const s = stack[--depth];
    set(s[0], s[1], s[2], s[3], s[4], s[5]);
    font = s[6];
  };
  ctx.setTransform = (a, b, c, d, e, f) => {
    P.setTransform.call(ctx, a, b, c, d, e, f);
    if (a == null) set(1, 0, 0, 1, 0, 0);
    else if (typeof a === 'object') set(a.a ?? a.m11 ?? 1, a.b ?? a.m12 ?? 0, a.c ?? a.m21 ?? 0, a.d ?? a.m22 ?? 1, a.e ?? a.m41 ?? 0, a.f ?? a.m42 ?? 0);
    else set(a, b, c, d, e, f);
  };
  ctx.resetTransform = () => {
    P.resetTransform.call(ctx);
    set(1, 0, 0, 1, 0, 0);
  };
  ctx.translate = (x, y) => {
    P.translate.call(ctx, x, y);
    tf[4] += tf[0] * x + tf[2] * y;
    tf[5] += tf[1] * x + tf[3] * y;
  };
  ctx.scale = (x, y) => {
    P.scale.call(ctx, x, y);
    tf[0] *= x; tf[1] *= x; tf[2] *= y; tf[3] *= y;
  };
  ctx.rotate = (r) => {
    P.rotate.call(ctx, r);
    const cos = Math.cos(r);
    const sin = Math.sin(r);
    mul(cos, sin, -sin, cos, 0, 0);
  };
  ctx.transform = (a, b, c, d, e, f) => {
    P.transform.call(ctx, a, b, c, d, e, f);
    mul(a, b, c, d, e, f);
  };
  Object.defineProperty(ctx, 'font', {
    configurable: true,
    get: () => font,
    set: (v) => {
      if (v === font) return;
      FONT.set.call(ctx, v);
      font = v; // 넣은 문자열 그대로 기억(정규화 값을 읽으면 또 문자열이 생긴다). 잘못된 값이어도 다음 다른 값은 그대로 들어간다
    },
  });
  ctx._resetState = () => {
    depth = 0;
    font = FONT.get.call(ctx);
    const m = P.getTransform.call(ctx);
    set(m.a, m.b, m.c, m.d, m.e, m.f);
  };
}

// 캔버스 크기를 바꾸거나 브라우저가 상태를 초기화한 뒤(진짜 값을 다시 읽는다). 프레임 밖에서만 부른다.
export function resetCtxState(ctx) {
  ctx._resetState?.();
}
