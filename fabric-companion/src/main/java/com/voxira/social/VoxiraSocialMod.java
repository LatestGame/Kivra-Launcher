package com.voxira.social;

import com.google.gson.JsonObject;
import com.voxira.social.ipc.VoxiraIpcClient;
import com.voxira.social.ui.VoxiraSocialScreen;
import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.fabric.api.client.event.lifecycle.v1.ClientTickEvents;
import net.fabricmc.fabric.api.client.keybinding.v1.KeyBindingHelper;
import net.minecraft.client.MinecraftClient;
import net.minecraft.client.option.KeyBinding;
import net.minecraft.client.util.InputUtil;
import org.lwjgl.glfw.GLFW;

public final class VoxiraSocialMod implements ClientModInitializer {
    private static VoxiraIpcClient ipc;
    private static KeyBinding toggleOverlayKey;
    private static volatile JsonObject latestState = new JsonObject();
    private static volatile String callLabel = "Не в звонке";

    @Override
    public void onInitializeClient() {
        toggleOverlayKey = KeyBindingHelper.registerKeyBinding(new KeyBinding(
            "key.voxira_social.overlay",
            InputUtil.Type.KEYSYM,
            GLFW.GLFW_KEY_F9,
            "category.voxira_social"
        ));

        ipc = new VoxiraIpcClient(msg -> {
            String type = msg.has("type") ? msg.get("type").getAsString() : "";
            if ("FRIENDS_SYNC".equals(type)) {
                latestState = msg;
            } else if ("CALL_STATE".equals(type) && msg.has("label")) {
                callLabel = msg.get("label").getAsString();
            }
        });
        ipc.start();

        ClientTickEvents.END_CLIENT_TICK.register(client -> {
            while (toggleOverlayKey.wasPressed()) {
                if (client.currentScreen instanceof VoxiraSocialScreen) {
                    client.setScreen(null);
                } else {
                    client.setScreen(new VoxiraSocialScreen(ipc, latestState, callLabel));
                }
            }
        });
    }
}
