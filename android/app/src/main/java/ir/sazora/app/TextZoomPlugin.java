package ir.sazora.app;

import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** بزرگ‌نمایی متن WebView بر اساس تنظیم «اندازه فونت» */
@CapacitorPlugin(name = "TextZoom")
public class TextZoomPlugin extends Plugin {
    @PluginMethod
    public void set(final PluginCall call) {
        final int percent = Math.max(80, Math.min(150, call.getInt("percent", 100)));
        if (getActivity() == null) {
            call.resolve();
            return;
        }
        // تنظیمات WebView فقط روی نخ اصلی مجاز است
        getActivity().runOnUiThread(() -> {
            try {
                if (getBridge() != null && getBridge().getWebView() != null) {
                    getBridge().getWebView().getSettings().setTextZoom(percent);
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("textzoom-failed");
            }
        });
    }
}
