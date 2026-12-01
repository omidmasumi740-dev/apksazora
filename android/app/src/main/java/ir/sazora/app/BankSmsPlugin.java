package ir.sazora.app;

import android.Manifest;
import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.Settings;
import android.provider.Telephony;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import org.json.JSONException;

import java.util.ArrayList;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * خواندن پیامک‌های فرستنده‌های انتخاب‌شده — فقط روی دستگاه.
 * هیچ داده‌ای به سرور فرستاده نمی‌شود و متن پیامک در بکاپ قرار نمی‌گیرد.
 */
@CapacitorPlugin(
    name = "BankSms",
    permissions = {
        @Permission(alias = "sms", strings = { Manifest.permission.READ_SMS })
    }
)
public class BankSmsPlugin extends Plugin {

    @PluginMethod
    public void checkPermission(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("sms") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void requestPermission(PluginCall call) {
        if (getPermissionState("sms") == PermissionState.GRANTED) {
            JSObject ret = new JSObject();
            ret.put("granted", true);
            call.resolve(ret);
            return;
        }
        requestPermissionForAlias("sms", call, "smsPermissionCallback");
    }

    @PermissionCallback
    private void smsPermissionCallback(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("granted", getPermissionState("sms") == PermissionState.GRANTED);
        call.resolve(ret);
    }

    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
        } catch (Exception ignored) {
            // بعضی لانچرها این تنظیمات را ندارند
        }
        call.resolve();
    }

    /** فقط شماره/عنوان فرستنده‌ها و تعداد پیامک — بدون خواندن متن */
    @PluginMethod
    public void listSenders(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("permission-denied");
            return;
        }

        Map<String, SenderInfo> map = new HashMap<>();
        Cursor c = null;
        try {
            ContentResolver cr = getContext().getContentResolver();
            c = cr.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                new String[] { Telephony.Sms.ADDRESS, Telephony.Sms.DATE },
                null,
                null,
                Telephony.Sms.DATE + " DESC"
            );
            if (c != null) {
                int addrIdx = c.getColumnIndex(Telephony.Sms.ADDRESS);
                int dateIdx = c.getColumnIndex(Telephony.Sms.DATE);
                int read = 0;
                while (c.moveToNext() && read < 10000) {
                    read++;
                    String address = c.getString(addrIdx);
                    long date = c.getLong(dateIdx);
                    if (address == null) continue;
                    String key = address.trim();
                    if (key.isEmpty()) continue;
                    SenderInfo info = map.get(key);
                    if (info == null) {
                        info = new SenderInfo(key);
                        map.put(key, info);
                    }
                    info.count++;
                    if (date > info.lastDate) info.lastDate = date;
                }
            }
        } catch (Exception e) {
            call.reject("read-failed");
            return;
        } finally {
            if (c != null) c.close();
        }

        List<SenderInfo> list = new ArrayList<>(map.values());
        Collections.sort(list, (a, b) -> Integer.compare(b.count, a.count));

        JSArray arr = new JSArray();
        for (int i = 0; i < list.size() && i < 50; i++) {
            SenderInfo info = list.get(i);
            JSObject o = new JSObject();
            o.put("address", info.address);
            o.put("count", info.count);
            o.put("lastDate", info.lastDate);
            arr.put(o);
        }

        JSObject ret = new JSObject();
        ret.put("senders", arr);
        call.resolve(ret);
    }

    /** خواندن متن پیامک‌ها فقط از فرستنده‌های مجاز و از تاریخ مشخص */
    @PluginMethod
    public void readMessages(PluginCall call) {
        if (getPermissionState("sms") != PermissionState.GRANTED) {
            call.reject("permission-denied");
            return;
        }

        JSArray senders = call.getArray("senders");
        if (senders == null || senders.length() == 0) {
            call.reject("no-senders");
            return;
        }

        List<String> args = new ArrayList<>();
        StringBuilder placeholders = new StringBuilder();
        try {
            for (int i = 0; i < senders.length(); i++) {
                String s = senders.getString(i);
                if (s == null || s.trim().isEmpty()) continue;
                if (placeholders.length() > 0) placeholders.append(",");
                placeholders.append("?");
                args.add(s.trim());
            }
        } catch (JSONException e) {
            call.reject("bad-senders");
            return;
        }
        if (args.isEmpty()) {
            call.reject("no-senders");
            return;
        }

        StringBuilder selection = new StringBuilder(
            Telephony.Sms.ADDRESS + " IN (" + placeholders + ")"
        );
        long since = call.getLong("since", 0L);
        if (since > 0) {
            selection.append(" AND ").append(Telephony.Sms.DATE).append(" >= ?");
            args.add(String.valueOf(since));
        }

        int limit = call.getInt("limit", 500);
        if (limit <= 0 || limit > 2000) limit = 500;

        JSArray arr = new JSArray();
        Cursor c = null;
        try {
            ContentResolver cr = getContext().getContentResolver();
            c = cr.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                new String[] {
                    Telephony.Sms._ID,
                    Telephony.Sms.ADDRESS,
                    Telephony.Sms.BODY,
                    Telephony.Sms.DATE
                },
                selection.toString(),
                args.toArray(new String[0]),
                Telephony.Sms.DATE + " DESC"
            );
            if (c != null) {
                int idIdx = c.getColumnIndex(Telephony.Sms._ID);
                int addrIdx = c.getColumnIndex(Telephony.Sms.ADDRESS);
                int bodyIdx = c.getColumnIndex(Telephony.Sms.BODY);
                int dateIdx = c.getColumnIndex(Telephony.Sms.DATE);
                int read = 0;
                while (c.moveToNext() && read < limit) {
                    String body = c.getString(bodyIdx);
                    if (body == null || body.trim().isEmpty()) continue;
                    read++;
                    JSObject o = new JSObject();
                    o.put("id", String.valueOf(c.getLong(idIdx)));
                    o.put("sender", c.getString(addrIdx));
                    o.put("body", body);
                    o.put("date", c.getLong(dateIdx));
                    arr.put(o);
                }
            }
        } catch (Exception e) {
            call.reject("read-failed");
            return;
        } finally {
            if (c != null) c.close();
        }

        JSObject ret = new JSObject();
        ret.put("messages", arr);
        call.resolve(ret);
    }

    private static class SenderInfo {
        final String address;
        int count;
        long lastDate;

        SenderInfo(String address) {
            this.address = address;
        }
    }
}
