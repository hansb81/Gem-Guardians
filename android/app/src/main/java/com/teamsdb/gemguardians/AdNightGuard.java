package com.teamsdb.gemguardians;

import android.app.AppComponentFactory;
import android.app.Notification;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import androidx.annotation.RequiresApi;
import com.capacitorjs.plugins.localnotifications.NotificationStorage;
import com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher;
import com.getcapacitor.JSObject;
import java.util.Calendar;
import java.util.TimeZone;
import org.json.JSONObject;

// 광고성 알림(채널 events)이 밤(21~8시, KST 또는 기기 현지)이나 그날 21시 뒤에 늦게 뜨는 것을 막는다(docs/notifications.md §12 N-1).
// 예약 알림이 모두 플러그인의 TimedNotificationPublisher를 거치므로, 매니페스트 appComponentFactory로 그 앞에 끼어든다.
// 안드로이드 8.1 이하는 appComponentFactory가 없다 - JS(src/platform/capacitor)가 광고성을 아예 예약하지 않는다.
@RequiresApi(28)
public class AdNightGuard extends AppComponentFactory {
    private static final String PUBLISHER = "com.capacitorjs.plugins.localnotifications.TimedNotificationPublisher";
    private static final String AD_CHANNEL = "events";

    @Override
    public BroadcastReceiver instantiateReceiver(ClassLoader cl, String className, Intent intent)
        throws InstantiationException, IllegalAccessException, ClassNotFoundException {
        return PUBLISHER.equals(className) ? new Guard() : super.instantiateReceiver(cl, className, intent);
    }

    private static class Guard extends BroadcastReceiver {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!isBlocked(context, intent)) new TimedNotificationPublisher().onReceive(context, intent);
        }
    }

    @SuppressWarnings("deprecation")
    private static boolean isBlocked(Context context, Intent intent) {
        Notification n = intent.getParcelableExtra(TimedNotificationPublisher.NOTIFICATION_KEY);
        if (n == null || !AD_CHANNEL.equals(n.getChannelId())) return false;
        long now = System.currentTimeMillis();
        if (isNight(now, TimeZone.getTimeZone("Asia/Seoul")) || isNight(now, TimeZone.getDefault())) return true;
        // extra.until = 그날 KST 21:00(src/notify/plan.js) - 다음 날 아침에야 깨어난 "내일 마감" 같은 지난 문구도 버린다.
        JSObject saved = new NotificationStorage(context).getSavedNotificationAsJSObject(String.valueOf(intent.getIntExtra("LocalNotificationId", -1)));
        JSONObject extra = saved == null ? null : saved.optJSONObject("extra");
        return extra != null && now >= extra.optLong("until", Long.MAX_VALUE);
    }

    static boolean isNight(long ms, TimeZone tz) {
        Calendar c = Calendar.getInstance(tz);
        c.setTimeInMillis(ms);
        int h = c.get(Calendar.HOUR_OF_DAY);
        return h < 8 || h >= 21;
    }
}
