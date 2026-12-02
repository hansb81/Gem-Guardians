// Play 인앱 업데이트 정보(getAppUpdateInfo 결과) 읽기 - 플러그인 enum을 받아서 판정만(node 테스트용으로 import 없음).
// available = 지금 받을 수 있음, downloaded = flexible로 다 받아 두고 아직 설치 안 함(껐다 켜도 [다시 시작]을 다시 보이게).
export function readPlayUpdate(info, { AppUpdateAvailability, FlexibleUpdateInstallStatus }) {
  return {
    available: info?.updateAvailability === AppUpdateAvailability.UPDATE_AVAILABLE,
    downloaded: info?.installStatus === FlexibleUpdateInstallStatus.DOWNLOADED,
  };
}
