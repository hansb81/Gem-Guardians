package com.teamsdb.gemguardians;

import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

// 이 앱의 알림 설정 화면 열기(docs/notifications.md §4 - 권한을 두 번 거부하면 시스템 창이 다시 안 떠서 여기로 보낸다).
// local-notifications 플러그인에는 정확 알람 설정 화면만 있다.
@CapacitorPlugin(name = "NotifySettings")
public class NotifySettingsPlugin extends Plugin {
    // adGuard = 광고성 야간 차단(AdNightGuard)이 되는 버전(안드로이드 9+).
    @PluginMethod
    public void info(PluginCall call) {
        call.resolve(new JSObject().put("adGuard", Build.VERSION.SDK_INT >= Build.VERSION_CODES.P));
    }

    @PluginMethod
    public void open(PluginCall call) {
        Intent i;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            i = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
        } else {
            i = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getContext().getPackageName(), null));
        }
        i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(i);
        call.resolve();
    }
}
