package com.voxira.social.ui;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.voxira.social.ipc.VoxiraIpcClient;
import net.minecraft.client.gui.DrawContext;
import net.minecraft.client.gui.screen.Screen;
import net.minecraft.client.gui.widget.ButtonWidget;
import net.minecraft.text.Text;

public final class VoxiraSocialScreen extends Screen {
    private final VoxiraIpcClient ipc;
    private final JsonObject state;
    private final String callLabel;

    public VoxiraSocialScreen(VoxiraIpcClient ipc, JsonObject state, String callLabel) {
        super(Text.literal("Voxira — Друзья и звонки"));
        this.ipc = ipc;
        this.state = state != null ? state : new JsonObject();
        this.callLabel = callLabel != null ? callLabel : "Не в звонке";
    }

    @Override
    protected void init() {
        int centerX = this.width / 2;
        int y = 52;
        JsonArray friends = state.has("friends") && state.get("friends").isJsonArray()
            ? state.getAsJsonArray("friends")
            : new JsonArray();

        for (int i = 0; i < Math.min(friends.size(), 7); i++) {
            JsonObject f = friends.get(i).getAsJsonObject();
            String name = f.has("name") ? f.get("name").getAsString() : "Friend";
            boolean online = f.has("online") && f.get("online").getAsBoolean();
            int rowY = y + i * 28;

            if (online) {
                addDrawableChild(ButtonWidget.builder(Text.literal("Позвонить"), b -> {
                    ipc.sendFriendCommand("START_CALL", name);
                    if (client != null) client.setScreen(null);
                }).dimensions(centerX + 20, rowY, 72, 20).build());

                addDrawableChild(ButtonWidget.builder(Text.literal("Пригласить"), b -> {
                    ipc.sendFriendCommand("INVITE_FRIEND", name);
                    if (client != null) client.setScreen(null);
                }).dimensions(centerX + 98, rowY, 76, 20).build());
            }
        }

        addDrawableChild(ButtonWidget.builder(Text.literal("Закрыть"), b -> close())
            .dimensions(centerX - 50, this.height - 34, 100, 20)
            .build());
    }

    @Override
    public void render(DrawContext context, int mouseX, int mouseY, float delta) {
        renderBackground(context, mouseX, mouseY, delta);
        context.drawCenteredTextWithShadow(this.textRenderer, this.title, this.width / 2, 16, 0xFFFFFF);
        context.drawCenteredTextWithShadow(this.textRenderer, Text.literal("Звонок: " + callLabel), this.width / 2, 30, 0xA8F5C8);

        JsonArray friends = state.has("friends") && state.get("friends").isJsonArray()
            ? state.getAsJsonArray("friends")
            : new JsonArray();

        int leftX = this.width / 2 - 175;
        int y = 56;
        if (friends.isEmpty()) {
            context.drawCenteredTextWithShadow(this.textRenderer, Text.literal("Друзей пока нет — добавьте их в лаунчере"), this.width / 2, 90, 0xAAAAAA);
        } else {
            for (int i = 0; i < Math.min(friends.size(), 7); i++) {
                JsonElement el = friends.get(i);
                JsonObject f = el.getAsJsonObject();
                String name = f.has("name") ? f.get("name").getAsString() : "?";
                boolean online = f.has("online") && f.get("online").getAsBoolean();
                String act = f.has("activity") ? f.get("activity").getAsString() : "";
                int rowY = y + i * 28;
                context.drawTextWithShadow(this.textRenderer, (online ? "● " : "○ ") + name, leftX, rowY, online ? 0x55FF88 : 0x888888);
                context.drawTextWithShadow(this.textRenderer, act, leftX + 95, rowY, 0xB8C4BC);
            }
        }
        super.render(context, mouseX, mouseY, delta);
    }
}
