package com.teamsdb.gemguardians;

import static org.junit.Assert.assertEquals;

import java.time.Instant;
import java.util.TimeZone;
import org.junit.Test;

public class AdNightGuardTest {
    @Test
    public void nightIs21To8() {
        TimeZone kst = TimeZone.getTimeZone("Asia/Seoul");
        String[][] cases = { { "07:59", "true" }, { "08:00", "false" }, { "20:59", "false" }, { "21:00", "true" }, { "00:00", "true" } };
        for (String[] c : cases) {
            long ms = Instant.parse("2026-12-02T" + c[0] + ":00Z").toEpochMilli() - 9 * 3600_000L;
            assertEquals(c[0], Boolean.parseBoolean(c[1]), AdNightGuard.isNight(ms, kst));
        }
    }
}
