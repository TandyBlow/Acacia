<template>
  <!-- Bottom action bar: context-sensitive -->
  <div class="bottom-actions">
    <template v-if="chatMode === 'idle'">
      <div class="action-glass-host">
        <GlassWrapper
          interactive
          :pressed="isChatSunk"
          @click="emit('toggleChat')"
        >
          <div class="action-inner">
            <span class="action-label">{{ $t('editor.chatGenerate') }}</span>
          </div>
        </GlassWrapper>
      </div>
      <div class="action-glass-host">
        <GlassWrapper
          interactive
          :pressed="isFileSunk"
          @click="emit('startChatFile')"
        >
          <div class="action-inner">
            <span class="action-label">{{ $t('editor.fileImport') }}</span>
          </div>
        </GlassWrapper>
      </div>
      <div v-if="canShare" class="action-glass-host">
        <GlassWrapper interactive @click="emit('share')">
          <div class="action-inner"><span class="action-label">分享</span></div>
        </GlassWrapper>
      </div>
    </template>

    <div v-else-if="chatMode === 'text_input'" class="action-glass-host">
      <GlassWrapper interactive @click="emit('toggleChat')">
        <div class="action-inner">
          <span class="action-label">{{ $t('editor.exitChat') }}</span>
        </div>
      </GlassWrapper>
    </div>
    <div v-else-if="chatMode === 'file_upload'" class="action-glass-host">
      <GlassWrapper interactive @click="emit('startChatFile')">
        <div class="action-inner">
          <span class="action-label">{{ $t('editor.cancel') }}</span>
        </div>
      </GlassWrapper>
    </div>

    <!-- conversing: chat controls -->
    <template v-else-if="chatMode === 'conversing'">
      <div class="action-glass-host">
        <GlassWrapper interactive :disabled="isBusy" @click="emit('regenerate')">
          <div class="action-inner">
            <span class="action-label">{{ $t('editor.regenerate') }}</span>
          </div>
        </GlassWrapper>
      </div>
      <div class="action-glass-host">
        <GlassWrapper interactive :disabled="isBusy" @click="emit('markConcept')">
          <div class="action-inner">
            <span class="action-label">{{ $t('editor.markConcept') }}</span>
          </div>
        </GlassWrapper>
      </div>
      <div class="action-glass-host">
        <GlassWrapper interactive @click="emit('toggleChat')">
          <div class="action-inner">
            <span class="action-label">{{ $t('editor.exitChat') }}</span>
          </div>
        </GlassWrapper>
      </div>
    </template>
  </div>
</template>

<script setup lang="ts">
import GlassWrapper from '../ui/GlassWrapper.vue'
import type { ChatMode } from '../../composables/useNodeChat'

defineProps<{
  canShare?: boolean
  chatMode: ChatMode
  isBusy: boolean
  isChatSunk: boolean
  isFileSunk: boolean
}>()

const emit = defineEmits<{
  share: []
  toggleChat: []
  startChatFile: []
  regenerate: []
  markConcept: []
}>()
</script>

<style scoped src="./MarkdownEditorBottomBar.1.css"></style>
