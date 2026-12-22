package com.thaharnsiam.rta;

import android.app.Activity;
import android.content.ActivityNotFoundException;
import android.content.ComponentName;
import android.content.Intent;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import androidx.browser.customtabs.CustomTabColorSchemeParams;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsServiceConnection;
import androidx.browser.customtabs.CustomTabsSession;
import androidx.browser.trusted.TrustedWebActivityIntentBuilder;

/** เปิดเว็บของแมพแบบเต็มจอด้วย Chrome ในเครื่อง (Trusted Web Activity) เว็บอัปเดตเมื่อไร แอปได้ของใหม่ทันที */
public class LaunchActivity extends Activity {
    private static final Uri HOME = Uri.parse("https://thaimil-dashboard-f58a.vercel.app/?page=home&from=android");
    private static final int BACK = 0xFF0C110D;

    private CustomTabsServiceConnection connection;
    private boolean launched;

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state != null && state.getBoolean("launched")) {
            // ระบบเคยปิดแอปไปแล้ว ผู้ใช้กดย้อนกลับมาจากหน้าเว็บ
            finish();
            return;
        }
        String provider = provider();
        if (provider == null) {
            openBrowser();
            return;
        }
        connection = new CustomTabsServiceConnection() {
            @Override
            public void onCustomTabsServiceConnected(ComponentName name, CustomTabsClient client) {
                if (launched || isFinishing()) return;
                client.warmup(0);
                CustomTabsSession session = client.newSession(null);
                if (session == null) openBrowser();
                else openApp(session);
            }

            @Override
            public void onServiceDisconnected(ComponentName name) {}
        };
        if (!CustomTabsClient.bindCustomTabsService(this, provider, connection)) {
            connection = null;
            openBrowser();
            return;
        }
        // Chrome ไม่ตอบ: ไม่ปล่อยให้ค้างที่หน้าโลโก้
        new Handler(Looper.getMainLooper()).postDelayed(this::openBrowser, 6000);
    }

    /** เบราว์เซอร์ที่เปิดเว็บเต็มจอได้ ใช้ Chrome ก่อน */
    private String provider() {
        Intent service = new Intent("android.support.customtabs.action.CustomTabsService").addCategory("androidx.browser.trusted.category.TrustedWebActivities");
        String found = null;
        for (ResolveInfo info : getPackageManager().queryIntentServices(service, 0)) {
            String name = info.serviceInfo.packageName;
            if (name.equals("com.android.chrome")) return name;
            if (found == null) found = name;
        }
        return found;
    }

    private void openApp(CustomTabsSession session) {
        CustomTabColorSchemeParams colors = new CustomTabColorSchemeParams.Builder().setToolbarColor(BACK).setNavigationBarColor(BACK).build();
        launched = true;
        try {
            new TrustedWebActivityIntentBuilder(HOME).setDefaultColorSchemeParams(colors).build(session).launchTrustedWebActivity(this);
        } catch (ActivityNotFoundException e) {
            launched = false;
            openBrowser();
        }
    }

    private void openBrowser() {
        if (launched || isFinishing()) return;
        launched = true;
        try {
            startActivity(new Intent(Intent.ACTION_VIEW, HOME).addCategory(Intent.CATEGORY_BROWSABLE));
        } catch (ActivityNotFoundException e) {
            Toast.makeText(this, R.string.no_browser, Toast.LENGTH_LONG).show();
        }
        finish();
    }

    @Override
    protected void onRestart() {
        super.onRestart();
        if (launched) finish();
    }

    @Override
    protected void onSaveInstanceState(Bundle state) {
        super.onSaveInstanceState(state);
        state.putBoolean("launched", launched);
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (connection != null) unbindService(connection);
    }
}
