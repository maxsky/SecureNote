<!-- Passkey 的分区不认识私密笔记本：「用于解锁私密笔记本」由私密笔记本的功能域插进每一行（和桌面 SettingsPage.vue 的做法一样）。 -->
<script setup lang="ts">
import PasskeysSection from '../../passkeys/ui-mobile/PasskeysSection.vue';
import PasskeyUnlockAction from '../../vault/ui-mobile/PasskeyUnlockAction.vue';
</script>

<template>
    <PasskeysSection>
        <template #actions="{ passkey, reload }">
            <PasskeyUnlockAction :passkey="passkey" @changed="reload" />
        </template>
    </PasskeysSection>
</template>
