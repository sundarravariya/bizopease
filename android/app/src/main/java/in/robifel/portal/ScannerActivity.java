package in.robifel.portal;

import android.app.Activity;
import android.content.Context;
import android.content.Intent;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.Path;
import android.graphics.RectF;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Bundle;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.Size;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.MotionEvent;
import android.view.View;
import android.widget.FrameLayout;
import android.widget.TextView;

import androidx.activity.OnBackPressedCallback;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.Camera;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.FocusMeteringAction;
import androidx.camera.core.ImageAnalysis;
import androidx.camera.core.ImageProxy;
import androidx.camera.core.MeteringPoint;
import androidx.camera.core.Preview;
import androidx.camera.core.resolutionselector.AspectRatioStrategy;
import androidx.camera.core.resolutionselector.ResolutionSelector;
import androidx.camera.core.resolutionselector.ResolutionStrategy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowInsetsCompat;

import com.google.common.util.concurrent.ListenableFuture;
import com.google.zxing.BarcodeFormat;
import com.google.zxing.BinaryBitmap;
import com.google.zxing.DecodeHintType;
import com.google.zxing.MultiFormatReader;
import com.google.zxing.NotFoundException;
import com.google.zxing.PlanarYUVLuminanceSource;
import com.google.zxing.Result;
import com.google.zxing.common.HybridBinarizer;

import java.nio.ByteBuffer;
import java.util.Arrays;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Full-screen scanner: main back camera, a small frame with a red line across it, beep + vibrate on a read.
 * Only the area around the frame is decoded, so other codes on the label are ignored.
 */
public class ScannerActivity extends AppCompatActivity {

    private PreviewView previewView;
    private Overlay overlay;
    private Camera camera;
    private ExecutorService analyzer;
    private final AtomicBoolean done = new AtomicBoolean(false);
    private MultiFormatReader reader;
    private boolean torchOn = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent in = getIntent();
        boolean qr = in.getBooleanExtra("qr", false);
        String hint = in.getStringExtra("hint");
        if (hint == null || hint.isEmpty()) hint = qr ? "Hold the QR code inside the frame" : "Line the barcode up with the red line";

        reader = new MultiFormatReader();
        Map<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
        List<BarcodeFormat> formats = qr ? Arrays.asList(BarcodeFormat.QR_CODE) : Arrays.asList(
                // only what labels and packs carry; loose formats (codabar, itf, upc_e...) misread text and lines
                BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.EAN_13, BarcodeFormat.QR_CODE);
        hints.put(DecodeHintType.POSSIBLE_FORMATS, formats);
        hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE);
        reader.setHints(hints);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(0xFF0E0E0D);
        previewView = new PreviewView(this);
        // FIT_CENTER shows the whole camera picture; FILL_CENTER cropped it to the tall screen and looked zoomed in.
        previewView.setScaleType(PreviewView.ScaleType.FIT_CENTER);
        previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        root.addView(previewView, new FrameLayout.LayoutParams(-1, -1));
        overlay = new Overlay(this);
        root.addView(overlay, new FrameLayout.LayoutParams(-1, -1));

        // Top bar: title + Close
        FrameLayout top = new FrameLayout(this);
        TextView title = text(in.getStringExtra("title"), 16, true);
        top.addView(title, new FrameLayout.LayoutParams(-2, -2, Gravity.START | Gravity.CENTER_VERTICAL));
        TextView close = pill("Close");
        close.setOnClickListener(v -> cancel(null));
        top.addView(close, new FrameLayout.LayoutParams(-2, dp(44), Gravity.END | Gravity.CENTER_VERTICAL));
        root.addView(top, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        TextView hintView = text(hint, 14, false);
        hintView.setGravity(Gravity.CENTER);
        hintView.setAlpha(0.85f);
        overlay.hintView = hintView;
        root.addView(hintView, new FrameLayout.LayoutParams(-1, -2, Gravity.TOP));

        TextView light = pill("Light");
        light.setVisibility(View.GONE);
        light.setOnClickListener(v -> {
            if (camera == null) return;
            torchOn = !torchOn;
            camera.getCameraControl().enableTorch(torchOn);
            stylePill(light, torchOn);
        });
        FrameLayout.LayoutParams lp = new FrameLayout.LayoutParams(-2, dp(44), Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        root.addView(light, lp);

        int pad = dp(16);
        ViewCompat.setOnApplyWindowInsetsListener(root, (v, insets) -> {
            Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
            top.setPadding(pad, bars.top + dp(10), pad, dp(10));
            lp.bottomMargin = bars.bottom + dp(20);
            light.setLayoutParams(lp);
            return insets;
        });
        setContentView(root);
        getWindow().setStatusBarColor(Color.TRANSPARENT);

        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override public void handleOnBackPressed() { cancel(null); }
        });

        // Tap to focus
        previewView.setOnTouchListener((v, e) -> {
            if (e.getAction() == MotionEvent.ACTION_UP && camera != null) {
                MeteringPoint p = previewView.getMeteringPointFactory().createPoint(e.getX(), e.getY());
                camera.getCameraControl().startFocusAndMetering(
                        new FocusMeteringAction.Builder(p).setAutoCancelDuration(3, TimeUnit.SECONDS).build());
                v.performClick();
            }
            return true;
        });

        analyzer = Executors.newSingleThreadExecutor();
        ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(this);
        future.addListener(() -> {
            try {
                ProcessCameraProvider provider = future.get();
                // 4:3 = the sensor's full field of view (16:9 cuts off top and bottom). Decoding runs on a
                // smaller frame than the preview: plenty for a label barcode, and far less work per frame.
                ResolutionSelector previewSel = new ResolutionSelector.Builder()
                        .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                        .setResolutionStrategy(new ResolutionStrategy(new Size(1920, 1440),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                        .build();
                ResolutionSelector sel = new ResolutionSelector.Builder()
                        .setAspectRatioStrategy(AspectRatioStrategy.RATIO_4_3_FALLBACK_AUTO_STRATEGY)
                        .setResolutionStrategy(new ResolutionStrategy(new Size(1600, 1200),
                                ResolutionStrategy.FALLBACK_RULE_CLOSEST_LOWER_THEN_HIGHER))
                        .build();
                Preview preview = new Preview.Builder().setResolutionSelector(previewSel).build();
                preview.setSurfaceProvider(previewView.getSurfaceProvider());
                ImageAnalysis analysis = new ImageAnalysis.Builder()
                        .setResolutionSelector(sel)
                        .setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST)
                        .build();
                analysis.setAnalyzer(analyzer, this::analyze);
                provider.unbindAll();
                // DEFAULT_BACK_CAMERA is the phone's main (wide) camera, never the telephoto lens.
                camera = provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis);
                if (camera.getCameraInfo().hasFlashUnit()) light.setVisibility(View.VISIBLE);
            } catch (Exception ex) {
                cancel("The camera could not start: " + ex.getMessage());
            }
        }, ContextCompat.getMainExecutor(this));
    }

    private void analyze(ImageProxy image) {
        try {
            if (done.get()) return;
            ImageProxy.PlaneProxy plane = image.getPlanes()[0];
            ByteBuffer buf = plane.getBuffer();
            int w = image.getWidth(), h = image.getHeight(), stride = plane.getRowStride();
            if (yBuf == null || yBuf.length != w * h) { yBuf = new byte[w * h]; rotBuf = new byte[w * h]; }
            byte[] y = yBuf;
            buf.rewind();
            for (int row = 0; row < h; row++) {
                buf.position(row * stride);
                buf.get(y, row * w, w);
            }
            int rot = image.getImageInfo().getRotationDegrees();
            byte[] data = y;
            int W = w, H = h;
            if (rot == 90 || rot == 270) {  // portrait: turn the frame upright so it matches the screen
                data = rotBuf;
                for (int r = 0; r < h; r++)
                    for (int c = 0; c < w; c++)
                        data[rot == 90 ? c * h + (h - 1 - r) : (w - 1 - c) * h + r] = y[r * w + c];
                W = h; H = w;
            }
            // Map the on-screen frame (plus a margin) into image coordinates (preview is FILL_CENTER).
            RectF box = overlay.box;
            int vw = previewView.getWidth(), vh = previewView.getHeight();
            int left = 0, topY = 0, cw = W, ch = H;
            if (box != null && vw > 0 && vh > 0) {
                float scale = Math.min(vw / (float) W, vh / (float) H);   // FIT_CENTER
                float offX = (W * scale - vw) / 2f, offY = (H * scale - vh) / 2f;
                float padX = box.width() * 0.12f, padY = box.height() * 0.6f;
                left = clamp((int) ((box.left - padX + offX) / scale), 0, W - 1);
                topY = clamp((int) ((box.top - padY + offY) / scale), 0, H - 1);
                int right = clamp((int) ((box.right + padX + offX) / scale), left + 1, W);
                int bottom = clamp((int) ((box.bottom + padY + offY) / scale), topY + 1, H);
                cw = right - left; ch = bottom - topY;
            }
            PlanarYUVLuminanceSource src = new PlanarYUVLuminanceSource(data, W, H, left, topY, cw, ch, false);
            Result r;
            try {
                r = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(src)));
            } catch (NotFoundException nf) {
                r = null;
            } finally {
                reader.reset();
            }
            String v = r != null && r.getText() != null ? r.getText().trim() : "";
            boolean ok = !v.isEmpty() && (r.getBarcodeFormat() == BarcodeFormat.QR_CODE ? v.length() >= 3
                    : v.length() >= 6 && v.matches("[!-~ ]+") && v.matches(".*[0-9].*"));
            if (!ok) { if (++misses > 3) { lastValue = ""; seen = 0; misses = 0; } }
            else { misses = 0; if (v.equals(lastValue)) seen++; else { lastValue = v; seen = 1; } }
            // the same value in two frames in a row, so a single misread never gets through
            if (ok && seen >= 2 && done.compareAndSet(false, true)) {
                String value = v;
                runOnUiThread(() -> deliver(value));
            }
        } catch (Exception ignored) {
            // a bad frame: try the next one
        } finally {
            image.close();
        }
    }

    private byte[] yBuf, rotBuf;       // reused every frame (no 2 MB allocations per frame)
    private String lastValue = "";
    private int seen = 0, misses = 0;

    private void deliver(String value) {
        overlay.setHit();
        try {
            ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_MUSIC, 90);
            tg.startTone(ToneGenerator.TONE_PROP_BEEP, 120);
            overlay.postDelayed(tg::release, 400);
        } catch (Exception ignored) { }
        try {
            Vibrator vib = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vib != null) {
                if (Build.VERSION.SDK_INT >= 26) vib.vibrate(VibrationEffect.createOneShot(40, VibrationEffect.DEFAULT_AMPLITUDE));
                else vib.vibrate(40);
            }
        } catch (Exception ignored) { }
        Intent out = new Intent();
        out.putExtra("value", value);
        setResult(Activity.RESULT_OK, out);
        overlay.postDelayed(this::finish, 180);
    }

    private void cancel(String error) {
        if (!done.compareAndSet(false, true) && error == null) { finish(); return; }
        Intent out = new Intent();
        if (error != null) out.putExtra("error", error);
        setResult(Activity.RESULT_CANCELED, out);
        finish();
    }

    @Override
    protected void onDestroy() {
        super.onDestroy();
        if (analyzer != null) analyzer.shutdown();
    }

    // -- small view helpers --------------------------------------------------------------------------------
    private int dp(float v) {
        return Math.round(TypedValue.applyDimension(TypedValue.COMPLEX_UNIT_DIP, v, getResources().getDisplayMetrics()));
    }

    private static int clamp(int v, int lo, int hi) { return Math.max(lo, Math.min(hi, v)); }

    private TextView text(String s, int sp, boolean bold) {
        TextView t = new TextView(this);
        t.setText(s == null ? "" : s);
        t.setTextColor(Color.WHITE);
        t.setTextSize(TypedValue.COMPLEX_UNIT_SP, sp);
        if (bold) t.setTypeface(t.getTypeface(), android.graphics.Typeface.BOLD);
        return t;
    }

    private TextView pill(String s) {
        TextView t = text(s, 15, false);
        t.setGravity(Gravity.CENTER);
        t.setPadding(dp(18), 0, dp(18), 0);
        t.setMinWidth(dp(44));
        stylePill(t, false);
        return t;
    }

    private void stylePill(TextView t, boolean on) {
        GradientDrawable bg = new GradientDrawable();
        bg.setCornerRadius(dp(22));
        bg.setColor(on ? 0xFFE8D47A : 0x24FFFFFF);
        t.setBackground(bg);
        t.setTextColor(on ? 0xFF141414 : Color.WHITE);
    }

    /** Dims everything but the frame; white corners and a red line (green on a read). */
    private class Overlay extends View {
        RectF box;
        TextView hintView;
        boolean hit = false;
        private final Paint dim = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint corner = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint line = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint glow = new Paint(Paint.ANTI_ALIAS_FLAG);
        private final Paint fill = new Paint(Paint.ANTI_ALIAS_FLAG);

        Overlay(Context c) {
            super(c);
            dim.setColor(0x8C000000);
            corner.setStyle(Paint.Style.STROKE);
            corner.setStrokeWidth(dp(3));
            corner.setStrokeCap(Paint.Cap.ROUND);
            glow.setStrokeWidth(dp(6));
            fill.setColor(0x3834D399);
        }

        void setHit() { hit = true; invalidate(); }

        @Override
        protected void onSizeChanged(int w, int h, int ow, int oh) {
            float bw = Math.min(w * 0.74f, dp(340)), bh = Math.min(w * 0.30f, dp(136));
            float cx = w / 2f, cy = h * 0.44f;
            box = new RectF(cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2);
            if (hintView != null) {
                FrameLayout.LayoutParams p = (FrameLayout.LayoutParams) hintView.getLayoutParams();
                p.topMargin = (int) (box.bottom + dp(20));
                p.leftMargin = p.rightMargin = dp(24);
                hintView.setLayoutParams(p);
            }
        }

        @Override
        protected void onDraw(Canvas c) {
            if (box == null) return;
            float r = dp(12);
            Path mask = new Path();
            mask.setFillType(Path.FillType.EVEN_ODD);
            mask.addRect(0, 0, getWidth(), getHeight(), Path.Direction.CW);
            mask.addRoundRect(box, r, r, Path.Direction.CW);
            c.drawPath(mask, dim);
            if (hit) c.drawRoundRect(box, r, r, fill);
            int col = hit ? 0xFF34D399 : Color.WHITE;
            corner.setColor(col);
            float L = dp(22), x0 = box.left, y0 = box.top, x1 = box.right, y1 = box.bottom;
            Path p = new Path();
            p.moveTo(x0, y0 + L); p.lineTo(x0, y0 + r); p.quadTo(x0, y0, x0 + r, y0); p.lineTo(x0 + L, y0);
            p.moveTo(x1 - L, y0); p.lineTo(x1 - r, y0); p.quadTo(x1, y0, x1, y0 + r); p.lineTo(x1, y0 + L);
            p.moveTo(x0, y1 - L); p.lineTo(x0, y1 - r); p.quadTo(x0, y1, x0 + r, y1); p.lineTo(x0 + L, y1);
            p.moveTo(x1 - L, y1); p.lineTo(x1 - r, y1); p.quadTo(x1, y1, x1, y1 - r); p.lineTo(x1, y1 - L);
            c.drawPath(p, corner);
            int lc = hit ? 0xFF34D399 : 0xFFFF2D2D;
            float ly = box.centerY();
            glow.setColor((lc & 0x00FFFFFF) | 0x55000000);
            c.drawLine(box.left + dp(10), ly, box.right - dp(10), ly, glow);
            line.setColor(lc);
            line.setStrokeWidth(dp(2));
            c.drawLine(box.left + dp(10), ly, box.right - dp(10), ly, line);
        }
    }
}
