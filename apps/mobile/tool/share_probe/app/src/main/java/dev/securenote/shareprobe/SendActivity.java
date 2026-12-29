package dev.securenote.shareprobe;

import android.app.Activity;
import android.content.ClipData;
import android.content.ComponentName;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import android.os.StrictMode;
import android.util.Log;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;

/**
 * 把 files/share/ 下的文件（和文字）分享给 SecureNote：直接指定它的分享入口，免得弹出系统的分享面板。
 * mode：single（一个文件，ACTION_SEND）、multiple（ACTION_SEND_MULTIPLE）、text（只有文字）。
 * text、subject 是 UTF-8 的十六进制（不经过 adb shell 的引号）。raw：额外塞一个原样的地址（测 file:// 被拒）
 */
public class SendActivity extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        Intent source = getIntent();
        String mode = source.getStringExtra("mode");
        String names = source.getStringExtra("names");
        String text = decode(source.getStringExtra("text"));
        String subject = decode(source.getStringExtra("subject"));
        String raw = source.getStringExtra("raw");
        String target = source.getStringExtra("target");

        ArrayList<Uri> uris = new ArrayList<>();
        if (names != null && !names.isEmpty()) {
            for (String name : names.split(",")) {
                uris.add(new Uri.Builder().scheme("content").authority(ProbeProvider.AUTHORITY).appendPath(name).build());
            }
        }
        if (raw != null) {
            // 系统默认不让 App 把 file:// 地址发出去（FileUriExposedException）；想骗 SecureNote 读它自己私有文件的 App
            // 会这样关掉这项检查，这里照做
            StrictMode.setVmPolicy(new StrictMode.VmPolicy.Builder().build());
            uris.add(Uri.parse(raw));
        }

        Intent intent = new Intent("multiple".equals(mode) ? Intent.ACTION_SEND_MULTIPLE : Intent.ACTION_SEND);
        intent.setComponent(ComponentName.unflattenFromString(target != null ? target : "cc.maxsky.securenote/.ShareNib"));
        if (text != null) intent.putExtra(Intent.EXTRA_TEXT, text);
        if (subject != null) intent.putExtra(Intent.EXTRA_SUBJECT, subject);
        if ("multiple".equals(mode)) {
            intent.setType("*/*");
            intent.putParcelableArrayListExtra(Intent.EXTRA_STREAM, uris);
        } else if (!uris.isEmpty()) {
            intent.setType(new ProbeProvider().getType(uris.get(0)));
            intent.putExtra(Intent.EXTRA_STREAM, uris.get(0));
        } else {
            intent.setType("text/plain");
        }
        if (!uris.isEmpty()) {
            ClipData clip = ClipData.newRawUri("", uris.get(0));
            for (int i = 1; i < uris.size(); i++) clip.addItem(new ClipData.Item(uris.get(i)));
            intent.setClipData(clip);
            intent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        }
        try {
            startActivity(intent);
            Log.i("SecureNoteShareProbe", "sent " + mode + " with " + uris.size() + " item(s)");
        } catch (RuntimeException e) {
            Log.e("SecureNoteShareProbe", "send failed: " + e);
        }
        finish();
    }

    private static String decode(String hex) {
        if (hex == null || hex.isEmpty()) return null;
        byte[] bytes = new byte[hex.length() / 2];
        for (int i = 0; i < bytes.length; i++) bytes[i] = (byte) Integer.parseInt(hex.substring(i * 2, i * 2 + 2), 16);
        return new String(bytes, StandardCharsets.UTF_8);
    }
}
