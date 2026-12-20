package com.voxira.social.ipc;

import com.google.gson.*;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.gui.screen.TitleScreen;
import net.minecraft.client.gui.screen.multiplayer.ConnectScreen;
import net.minecraft.client.network.ServerAddress;
import net.minecraft.client.network.ServerInfo;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.UUID;
import java.util.function.Consumer;

public final class VoxiraIpcClient {
    private static final Logger LOG = LoggerFactory.getLogger("VoxiraSocial");
    private static final Gson GSON = new Gson();

    private final String pipePath = System.getenv("VOXIRA_IPC_PIPE");
    private final String authToken = System.getenv("VOXIRA_IPC_TOKEN");
    private final Consumer<JsonObject> onStateUpdate;

    private volatile boolean running = true;
    private BufferedWriter out;

    public VoxiraIpcClient(Consumer<JsonObject> onStateUpdate) {
        this.onStateUpdate = onStateUpdate;
    }

    public void start() {
        if (pipePath == null || authToken == null) {
            LOG.info("VOXIRA_IPC_* not present; overlay runs without launcher bridge.");
            return;
        }
        verifyOfflineSessionBinding();
        Thread t = new Thread(this::connectLoop, "voxira-ipc-thread");
        t.setDaemon(true);
        t.start();
    }

    private static void verifyOfflineSessionBinding() {
        var session = MinecraftClient.getInstance().getSession();
        String username = session.getUsername();
        UUID actual = session.getUuidOrNull();
        UUID expectedOffline = UUID.nameUUIDFromBytes(("OfflinePlayer:" + username).getBytes(StandardCharsets.UTF_8));
        if (actual != null && !actual.equals(expectedOffline) && session.getAccessToken().isEmpty()) {
            LOG.warn("Offline UUID mismatch for {}: actual={}, expected={}", username, actual, expectedOffline);
        }
    }

    private void connectLoop() {
        while (running) {
            try (RandomAccessFile pipe = new RandomAccessFile(pipePath, "rw")) {
                OutputStream os = new FileOutputStream(pipe.getFD());
                InputStream is = new FileInputStream(pipe.getFD());
                synchronized (this) {
                    this.out = new BufferedWriter(new OutputStreamWriter(os, StandardCharsets.UTF_8));
                }

                JsonObject auth = new JsonObject();
                auth.addProperty("type", "AUTH");
                auth.addProperty("token", authToken);
                auth.addProperty("pid", ProcessHandle.current().pid());
                send(auth);

                BufferedReader reader = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8));
                String line;
                while (running && (line = reader.readLine()) != null) {
                    JsonObject msg = JsonParser.parseString(line).getAsJsonObject();
                    handleMessage(msg);
                }
            } catch (Exception e) {
                synchronized (this) { this.out = null; }
                try { Thread.sleep(1500); } catch (InterruptedException ignored) { break; }
            }
        }
    }

    private void handleMessage(JsonObject msg) {
        String type = msg.has("type") ? msg.get("type").getAsString() : "";
        switch (type) {
            case "JOIN_SERVER" -> {
                String address = msg.get("address").getAsString();
                String label = msg.has("label") ? msg.get("label").getAsString() : "Мир друга";
                MinecraftClient mc = MinecraftClient.getInstance();
                mc.execute(() -> {
                    if (mc.world != null) mc.world.disconnect();
                    ServerAddress addr = ServerAddress.parse(address);
                    ServerInfo info = new ServerInfo(label, address, ServerInfo.ServerType.OTHER);
                    ConnectScreen.connect(new TitleScreen(), mc, addr, info, false, null);
                });
            }
            case "FRIENDS_SYNC", "CALL_STATE" -> onStateUpdate.accept(msg);
            default -> {}
        }
    }

    public synchronized void send(JsonObject obj) {
        if (out == null) return;
        try {
            out.write(GSON.toJson(obj));
            out.write('\n');
            out.flush();
        } catch (IOException e) {
            LOG.debug("IPC write failed", e);
        }
    }

    public void sendFriendCommand(String type, String friendName) {
        JsonObject req = new JsonObject();
        req.addProperty("type", type);
        req.addProperty("friend", friendName);
        send(req);
    }

    public void shutdown() { running = false; }
}
