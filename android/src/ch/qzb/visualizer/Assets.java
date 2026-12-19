package ch.qzb.visualizer;

import android.content.Context;
import java.io.IOException;
import java.io.InputStream;

/** Liefert die Web-Dateien aus assets/web/ (index.html = prototypes/phase2.html). */
final class Assets {
    private Assets() {}

    static String mime(String path) {
        String p = path.toLowerCase();
        if (p.endsWith(".html") || p.endsWith(".htm")) return "text/html";
        if (p.endsWith(".js") || p.endsWith(".mjs")) return "text/javascript";
        if (p.endsWith(".css")) return "text/css";
        if (p.endsWith(".json")) return "application/json";
        if (p.endsWith(".png")) return "image/png";
        if (p.endsWith(".svg")) return "image/svg+xml";
        if (p.endsWith(".wav")) return "audio/wav";
        if (p.endsWith(".wgsl")) return "text/plain";
        return "application/octet-stream";
    }

    /** path ohne führenden Slash; "" bzw. Ordner → index.html. null wenn nicht vorhanden oder ungültig. */
    static InputStream open(Context ctx, String path) {
        if (path == null) return null;
        int q = path.indexOf('?'); if (q >= 0) path = path.substring(0, q);
        int h = path.indexOf('#'); if (h >= 0) path = path.substring(0, h);
        while (path.startsWith("/")) path = path.substring(1);
        if (path.isEmpty() || path.endsWith("/")) path = path + "index.html";
        if (path.contains("..")) return null;
        try { return ctx.getAssets().open("web/" + path); } catch (IOException e) { return null; }
    }

    static String normalize(String path) {
        if (path == null) return "index.html";
        int q = path.indexOf('?'); if (q >= 0) path = path.substring(0, q);
        while (path.startsWith("/")) path = path.substring(1);
        if (path.isEmpty() || path.endsWith("/")) path = path + "index.html";
        return path;
    }
}
