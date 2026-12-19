package ch.qzb.visualizer;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/**
 * Minimaler HTTP-Server auf 127.0.0.1:PORT, liefert assets/web/ aus.
 * Nur für den Fall, dass die WebView kein WebGPU hat: Chrome behandelt 127.0.0.1 als sicheren Kontext.
 */
public class LocalServerService extends Service {
    static final int PORT = 8717;
    private static final String CH = "qzb_server";
    private volatile boolean running;
    private ServerSocket server;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if ("stop".equals(intent != null ? intent.getAction() : null)) { stopSelf(); return START_NOT_STICKY; }
        startAsForeground();
        if (!running) {
            running = true;
            new Thread(this::serve, "qzb-http").start();
        }
        return START_STICKY;
    }

    private void startAsForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            nm.createNotificationChannel(new NotificationChannel(CH, "Lokaler Server", NotificationManager.IMPORTANCE_LOW));
        }
        Intent stop = new Intent(this, LocalServerService.class).setAction("stop");
        PendingIntent pStop = PendingIntent.getService(this, 0, stop, PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b = Build.VERSION.SDK_INT >= 26 ? new Notification.Builder(this, CH) : new Notification.Builder(this);
        Notification n = b.setSmallIcon(R.drawable.ic_notif)
            .setContentTitle("QZB Visualizer")
            .setContentText("Server läuft auf 127.0.0.1:" + PORT)
            .setOngoing(true)
            .addAction(new Notification.Action.Builder(null, "Stoppen", pStop).build())
            .build();
        if (Build.VERSION.SDK_INT >= 34) startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(1, n);
    }

    private void serve() {
        try {
            server = new ServerSocket(PORT, 16, InetAddress.getByName("127.0.0.1"));
            while (running) {
                Socket s = server.accept();
                new Thread(() -> handle(s)).start();
            }
        } catch (Exception ignored) {
        }
    }

    private void handle(Socket s) {
        try (Socket sock = s) {
            BufferedReader r = new BufferedReader(new InputStreamReader(sock.getInputStream(), StandardCharsets.ISO_8859_1));
            String line = r.readLine();
            if (line == null) return;
            String[] parts = line.split(" ");
            String method = parts.length > 0 ? parts[0] : "";
            String path = parts.length > 1 ? parts[1] : "/";
            while ((line = r.readLine()) != null && !line.isEmpty()) { /* Header ignorieren */ }
            OutputStream out = sock.getOutputStream();
            String norm = Assets.normalize(path);
            InputStream in = Assets.open(this, norm);
            if (in == null || !(method.equals("GET") || method.equals("HEAD"))) {
                out.write("HTTP/1.1 404 Not Found\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".getBytes(StandardCharsets.ISO_8859_1));
                return;
            }
            byte[] body;
            try (InputStream is = in) { body = readAll(is); }
            String head = "HTTP/1.1 200 OK\r\nContent-Type: " + Assets.mime(norm) + "\r\nContent-Length: " + body.length
                + "\r\nCache-Control: no-cache\r\nConnection: close\r\n\r\n";
            out.write(head.getBytes(StandardCharsets.ISO_8859_1));
            if (method.equals("GET")) out.write(body);
            out.flush();
        } catch (Exception ignored) {
        }
    }

    private static byte[] readAll(InputStream in) throws java.io.IOException {
        java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
        byte[] buf = new byte[16384]; int n;
        while ((n = in.read(buf)) > 0) bo.write(buf, 0, n);
        return bo.toByteArray();
    }

    @Override
    public void onDestroy() {
        running = false;
        try { if (server != null) server.close(); } catch (Exception ignored) {}
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) { return null; }
}
