package pro.buildgithub.app;

import android.annotation.SuppressLint;
import android.app.Activity;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Bundle;
import android.util.Base64;
import android.util.Log;
import android.webkit.ConsoleMessage;
import android.webkit.JavascriptInterface;
import android.webkit.WebChromeClient;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;

import androidx.security.crypto.EncryptedSharedPreferences;
import androidx.security.crypto.MasterKey;

import java.nio.charset.StandardCharsets;

public class MainActivity extends Activity {

    private static final String TAG = "BuildGitHub";
    private static final String PREFS = "build_github_secure";
    private static final String KEY_TOKEN = "gh_token";

    private WebView web;
    private SharedPreferences secure;

    @SuppressLint("SetJavaScriptEnabled")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        secure = openSecureStore();

        web = new WebView(this);
        WebSettings s = web.getSettings();
        s.setJavaScriptEnabled(true);
        s.setDomStorageEnabled(true);
        s.setAllowFileAccess(true);
        s.setTextZoom(100);
        s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);

        // A pagina e servida de file:///android_asset/. Sem estas duas flags
        // qualquer fetch() para https://api.github.com falha (origem opaca),
        // que era a razao pela qual a app mostrava a UI mas nada funcionava.
        s.setAllowFileAccessFromFileURLs(true);
        s.setAllowUniversalAccessFromFileURLs(true);

        if (BuildConfig.DEBUG) {
            WebView.setWebContentsDebuggingEnabled(true);
        }

        web.setWebViewClient(new WebViewClient());
        web.setWebChromeClient(new WebChromeClient() {
            @Override
            public boolean onConsoleMessage(ConsoleMessage m) {
                Log.d(TAG, m.message() + " @" + m.lineNumber());
                return true;
            }
        });
        web.addJavascriptInterface(new Bridge(), "Native");

        setContentView(web);
        web.loadUrl("file:///android_asset/index.html");
    }

    private SharedPreferences openSecureStore() {
        try {
            MasterKey key = new MasterKey.Builder(this)
                    .setKeyScheme(MasterKey.KeyScheme.AES256_GCM)
                    .build();
            return EncryptedSharedPreferences.create(
                    this, PREFS, key,
                    EncryptedSharedPreferences.PrefKeyEncryptionScheme.AES256_SIV,
                    EncryptedSharedPreferences.PrefValueEncryptionScheme.AES256_GCM);
        } catch (Exception e) {
            // Keystore indisponivel: guarda apenas no sandbox privado da app.
            return getSharedPreferences("build_github_private", MODE_PRIVATE);
        }
    }

    @Override
    public void onBackPressed() {
        if (web != null && web.canGoBack()) {
            web.goBack();
        } else {
            super.onBackPressed();
        }
    }

    public class Bridge {

        @JavascriptInterface
        public String getToken() {
            String encoded = secure.getString(KEY_TOKEN, "");
            if (encoded == null || encoded.isEmpty()) return "";
            try {
                return new String(Base64.decode(encoded, Base64.NO_WRAP), StandardCharsets.UTF_8);
            } catch (Exception e) {
                return "";
            }
        }

        @JavascriptInterface
        public void setToken(String token) {
            String value = token == null ? "" : token.trim();
            secure.edit()
                    .putString(KEY_TOKEN, Base64.encodeToString(value.getBytes(StandardCharsets.UTF_8), Base64.NO_WRAP))
                    .apply();
        }

        @JavascriptInterface
        public void clearToken() {
            secure.edit().remove(KEY_TOKEN).apply();
        }

        @JavascriptInterface
        public String appVersion() {
            try {
                return getPackageManager().getPackageInfo(getPackageName(), 0).versionName;
            } catch (Exception e) {
                return "0.0.0";
            }
        }

        @JavascriptInterface
        public void toast(final String message) {
            runOnUiThread(() -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show());
        }

        @JavascriptInterface
        public void openExternal(final String url) {
            try {
                Intent i = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(i);
            } catch (Exception e) {
                toast("Nenhuma app para abrir este link");
            }
        }
    }
}
