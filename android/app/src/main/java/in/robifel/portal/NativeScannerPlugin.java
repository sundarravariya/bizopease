package in.robifel.portal;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;

import androidx.activity.result.ActivityResult;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Barcode scanner on the phone's main back camera (CameraX) with ZXing decoding: no Google ML Kit and no
 * browser camera (which on some phones, e.g. ColorOS, opens the telephoto lens).
 * JS: NativeScanner.scan({ title, hint, qr }) -> { value }  (rejects with "Scan cancelled").
 */
@CapacitorPlugin(name = "NativeScanner", permissions = @Permission(alias = "camera", strings = { Manifest.permission.CAMERA }))
public class NativeScannerPlugin extends Plugin {

    @PluginMethod
    public void scan(PluginCall call) {
        if (getPermissionState("camera") != PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "afterPermission");
            return;
        }
        open(call);
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        if (getPermissionState("camera") == PermissionState.GRANTED) open(call);
        else call.reject("Camera permission is needed to scan. Allow the camera for BizOpease in phone settings.");
    }

    private void open(PluginCall call) {
        Intent i = new Intent(getContext(), ScannerActivity.class);
        i.putExtra("title", call.getString("title", "Scan barcode"));
        i.putExtra("hint", call.getString("hint", ""));
        i.putExtra("qr", call.getBoolean("qr", false));
        startActivityForResult(call, i, "onScanned");
    }

    @ActivityCallback
    private void onScanned(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Intent data = result.getData();
        if (result.getResultCode() == Activity.RESULT_OK && data != null && data.getStringExtra("value") != null) {
            JSObject ret = new JSObject();
            ret.put("value", data.getStringExtra("value"));
            call.resolve(ret);
        } else {
            String err = data != null ? data.getStringExtra("error") : null;
            call.reject(err != null ? err : "Scan cancelled");
        }
    }
}
