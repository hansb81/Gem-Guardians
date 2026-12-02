# 일본어(ja.js) 감수 메모 (2026-12-02)

원어민 감수 전에 Claude Code가 en/ko와 대조해 미리 본 결과. **원어민 감수와 법률 검토를 대신하지 않는다.**
감수자는 아래 "반영한 것"이 맞는지, "남은 것"을 고칠지 본다. 스토리(story.*)는 작가 대본(story-ja.md) 그대로라 오타만 본다.

## 결정 (사용자, 2026-12-02)
- 구매 안내 미성년(`shop.notice.minor`): 나이를 빼고 「未成年の方は…」. 한국(만 19세)·일본(18세 미만) 어느 법이 적용돼도 틀리지 않게. ko·en·약관은 한국 민법 기준 만 19세 그대로.
- 광고성 알림 표기(`notify.adPrefix`): 언어와 상관없이 `(광고)`를 붙인다 - ko `(광고)`, en `(광고) [Ad]`, ja `(광고)【広告】`. 언어 설정이 사는 나라와 다를 수 있어서(정보통신망법 §50). docs/notifications.md §2·§5.
- 계정 삭제 뒤 플레이어 ID: 서버를 처리방침에 맞춤(20261202010000_delete_scrub.sql - 결제 원본·서버 로그의 ID를 'deleted'로).

## 반영한 것 (높음·중간)
| 키 | 전 | 후 |
|---|---|---|
| shop.notice.refund, shop.withdraw.* | 申込みを撤回 / 撤回できません | 購入の取り消し(返金) / 取り消し(返金)できません (한국 법률어 '청약철회' 직역을 풀어 씀) |
| shop.withdraw.slot4 | 虹を使うと | 虹の結晶を使うと (팩 구성품 아이템) |
| menu.icon.mail, menu.mail.title, net.mail.empty, help 우편 줄 | メール | プレゼント / プレゼントボックス (환불 안내의 メール=이메일과 구분) |
| menu.deleteAccount.body | 法律により | 関係法令に基づき |
| 기간·리셋 표기 5곳 | (韓国時間) | (日本時間) (같은 UTC+9) |
| menu.icon.attendance | ログイン | ログボ (계정 로그인과 구분) |
| menu.saveConflict.paidConfirm | 4番目のスロット | 4番目の枠 |
| menu.saveConflict.statue | 石像Lv合計 | 守護者Lv合計 |
| spirit.effect.cascade·paint | %p | pt |
| spirit.grade.epic, help 정령 등급 | 英雄 | エピック |
| menu.pushRecheck.body | 通知の受信を続けますか？ | お得・イベント通知の受信を続けますか？ (광고성 동의만 묻는 화면) |
| notify.n5.title | シーズンが今夜0時に終了 | 今夜24時にシーズン終了 |
| menu.coupon.err.platform | この版では | このストアでは |
| mine.vein.amethyst | 紫水晶鉱脈 | アメジスト鉱脈 |
| net.att.claimed, net.mail.claimed | 受取済 | 受取済み |

## 남은 것 (낮음 - 감수 때 판단)
- spirit.name.sup_clock ぜんまい精霊 → ぜんまいの精霊(다른 정령은 〜の精霊)
- shop.hdr.color.note …付与 · 最初から → …最初から使用可
- shop.withdraw.diaFirst 再度は受け取れません → 再び受け取ることはできません
- notify.n4.title {name} 明日終了 → {name}は明日終了
- notify.onBlocked オン(端末オフ) → オン(端末でオフ)
- help 경쟁 점수 到達ウェーブ x 1000 → ×
- menu.about.body 自社で制作 → 独自に制作
- title.tap 画面をタップ → タップしてスタート
- menu.deleteAccount.body 定期購読 → サブスクリプション
- 긴 문구 기기 확인: 「ブラウザのデータを消すと進行も消えます」, 「お得・イベント通知(広告)も受け取る」, 메뉴 아이콘 「プレゼント」 폭

## 일본어 법률 문서·스토어 (2026-12-02 초안)
- docs/terms.html·refund.html·privacy.html·delete-account.html에 `#ja` 참고 번역(영어판을 옮김, "韓国語版が優先" 명시). 감수 때 볼 것: 한국 기관 이름 직역(韓国消費者院, コンテンツ紛争調停委員会), Google Play 메뉴 경로(お支払いと定期購入 > 予算と履歴) 실제 화면과 같은지, プレイヤーID/会員番号 용어.
- 게임 안 약관·환불·처리방침 링크는 지금 언어 부분으로 연다(gameInfo.js legalUrl - ko는 맨 위, en `#en`, ja `#ja`).
- 스토어 스크린샷: store/screenshots/play_ja_1080x1920(`node tools/store_screenshots.mjs --ja`). 캡션 5개는 초안.
- 스토어 설명 글(짧은·긴 설명)은 저장소에 원문이 없어 아직 없음.

## 법률 문서 일본어 재확인 (2026-12-02, Claude Code)
한국어판·게임 안 표기(ja.js)와 대조해 고침: 약관 §4 이메일 통지 "할 수 있다"로(한국어판과 같게), §5 미성년 예외 "取り消しが制限されることがあります"(한국어판 "제한될 수 있습니다"), 購入履歴の復元 → 購入の復元, 月額パス → 月間パス, 返金ポリシー → 返金案内(게임 안 링크 이름), 환불 §3 "知ることができた日" 추가, §5 プレイヤーID → 会員番号, 기관명 韓国コンテンツ紛争調停委員会로 통일, 환불 본문 괄호·콜론 전각·제목 마침표 제거, 처리방침 石像レベル/ガーディアンの色 → 守護者.
영어판(#en) 약관 §4·§5도 같은 뜻으로 고침.
일본 법 쪽 확인 필요(번역 문제 아님, 전문가 검토 때): 特定商取引法に基づく表記, 資金決済法(유료 다이아 = 前払式支払手段 여부), 消費者契約法 제8조(무료 콘텐츠 면책 조항), 個人情報保護法의 외국 이전 정보 제공.
계정 삭제(delete-account.html #ja)도 확인: 메뉴 순서 '계정 > 맨 아래 계정 삭제' 바로잡음, 名前 → 氏名(처리방침과 같게), 定期購読 → 定期購入（サブスクリプション）, 返金のご案内 → 返金案内, 괄호·콜론 전각. 회원 번호 '8文字'는 플레이어 ID 앞 8글자(16진)라 그대로.

## 일본어 보류 (2026-12-02)
일본 법(資金決済法 제36조 등) 결정 전까지 일본어를 숨김(지우지 않음): 게임 언어 목록·기기 언어 자동 선택·저장된 ja 선택에서 제외(src/config/i18n.js HIDDEN), docs 4개 문서 #ja는 hidden + 日本語 링크 주석. 다시 열기 = HIDDEN에서 ja 빼고 docs의 hidden·주석 풀기, tests/locales.test.js deviceLocale 기대값 되돌리기.
