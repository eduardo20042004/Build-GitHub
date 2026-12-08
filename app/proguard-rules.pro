# Keep the JavaScript bridge methods reachable from WebView.
-keepclassmembers class pro.buildgithub.app.MainActivity$Bridge {
    @android.webkit.JavascriptInterface <methods>;
}
