package com.teamsdb.gemguardians;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NotifySettingsPlugin.class); // 앱 알림 설정 화면(src/platform/capacitor notifications.openSettings)
        super.onCreate(savedInstanceState);
    }
}
