// 공백 단위 줄바꿈. 일본어(가나·한자)는 공백이 없어 글자 사이에서도 나누되 가타카나 낱말·숫자·영문은 붙여 두고,
// 닫는 부호·장음·작은 가나는 줄 첫머리에, 여는 괄호는 줄 끝에 두지 않는다. 한국어·영어는 공백에서만 나눈다.
const JA = /[぀-ヿ一-鿿]/;
const OPEN = '「『【（(';
const NO_START = '、。，．！？!?」』】）)：:・…～々ーぁぃぅぇぉっゃゅょゎ';
const UNIT = new RegExp(`[${OPEN}]*(?:[ァ-ヺー]+|[ぁ-ゖ一-鿿]|[^ぁ-ゖァ-ヺー一-鿿${OPEN}${NO_START}]+)?[${NO_START}]*`, 'g');

export function units(word) {
  return JA.test(word) ? word.match(UNIT).filter(Boolean) : [word];
}

// measure(글자) -> 폭. 한 덩이가 maxW보다 길면 그 줄만 넘친다.
export function wrapText(text, maxW, measure) {
  const lines = [];
  let line = '';
  for (const word of text.split(' ')) {
    let sep = line ? ' ' : '';
    for (const u of units(word)) {
      const next = line + sep + u;
      if (line && measure(next) > maxW) {
        lines.push(line);
        line = u;
      } else line = next;
      sep = '';
    }
  }
  lines.push(line);
  return lines;
}
