<template>
  <div :ref="ctx.editorRef" class="editor-root">
    <!-- Single activity area: always visible -->
    <div class="activity-layout">
      <div class="activity-glass-host">
        <GlassWrapper>
          <div class="activity-scroll">
            <!-- Save-protection banners: parse-integrity and version conflict -->
            <div v-if="integrityIssueText" class="editor-alert editor-alert-integrity" aria-live="polite">
              {{ integrityIssueText }}
            </div>
            <div v-if="saveConflict" class="editor-alert editor-alert-conflict" aria-live="polite">
              <div class="editor-alert-text">{{ t('editor.conflictTitle') }}</div>
              <div class="editor-alert-actions">
                <button
                  type="button"
                  class="editor-alert-btn editor-alert-btn-primary"
                  @click="resolveConflictKeepMine()"
                >{{ t('editor.conflictKeepMine') }}</button>
                <button
                  type="button"
                  class="editor-alert-btn"
                  @click="resolveConflictTakeServer()"
                >{{ t('editor.conflictTakeServer') }}</button>
              </div>
            </div>

            <div v-if="activeNode && sameNameNodePaths.length > 1" class="same-name-paths" aria-live="polite">
              <div class="same-name-paths-title">{{ t('editor.sameNamePathsTitle') }}</div>
              <div class="same-name-paths-list">
                <div
                  v-for="(path, index) in sameNameNodePaths"
                  :key="`${path}-${index}`"
                  class="same-name-path"
                >
                  {{ path }}
                </div>
              </div>
            </div>

            <!-- text_input mode: inline chat prompt in editor -->
            <template v-if="chatMode === 'text_input'">
              <EditorContent
                :editor="editor"
                class="editor-input"
                spellcheck="false"
              />
            </template>

            <!-- file_upload mode: file upload UI -->
            <div v-else-if="chatMode === 'file_upload'" class="chat-input-form">
              <FileUploadArea @uploaded="onFileUploaded" @removed="onFileRemoved" />
            </div>

            <!-- file_uploaded mode: file received, show action choice -->
            <MarkdownEditorFileChoice
              v-else-if="chatMode === 'file_uploaded' && pendingFile"
              :pending-file="pendingFile"
              :error-message="errorMessage"
              @fill="fillContentFromFile()"
              @line-by-line="startLineByLineChat()"
              @cancel="cancelFileUpload()"
            />

            <!-- idle or conversing: editor + optional conversation controls -->
            <template v-else>
              <label v-if="activeNode && chatMode === 'idle'" class="insert-picture" title="插入图片">
                <input type="file" accept="image/png,image/jpeg,image/webp" multiple
                  aria-label="插入图片" @change="chooseImages" />
                <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor"
                  stroke-width="1.6" stroke-linejoin="round" aria-hidden="true">
                  <rect x="3" y="4" width="18" height="16" rx="3"/>
                  <circle cx="9" cy="9" r="1.6"/>
                  <path d="m3 17 5-4 3 3 5-6 5 6"/>
                </svg>
              </label>
              <EditorContent
                :editor="editor"
                class="editor-input"
                :class="{ 'editor-readonly': chatMode === 'conversing' }"
                spellcheck="false"
              />

              <MarkdownEditorConversing
                v-if="chatMode === 'conversing'"
                :total-kp="totalKp"
                :current-kp-index="currentKpIndex"
                :is-completed="isCompleted"
                :current-sub-topic="currentSubTopic"
                v-model:user-input="userInput"
                :is-busy="isBusy"
                :can-send="canSend"
                :progress-percent="progressPercent"
                @conv-keydown="onConvKeydown"
                @skip="onSkipTurn"
                @end="onEndConversation"
                @send="sendAnswer"
              />
            </template>
          </div>
        </GlassWrapper>
      </div>
    </div>

    <!-- Concept chips: clickable knowledge points extracted from conversation -->
    <div
      v-if="chatMode === 'text_input' && mentionedConcepts.length > 0"
      class="concept-chips-row"
    >
      <span
        v-for="concept in mentionedConcepts"
        :key="concept.name"
        class="concept-chip"
        :class="{
          'concept-chip-marked': markedConceptNames.has(concept.name),
          'concept-chip-verified': concept.verified,
        }"
        :title="concept.wiki_summary || concept.definition"
        @click="onConceptClick(concept.name)"
      >
        <span v-if="concept.verified" class="concept-chip-w-badge">W</span>
        {{ concept.name }}
        <span v-if="markedConceptNames.has(concept.name)" class="concept-chip-check">&#10003;</span>
      </span>
    </div>

    <!-- Navigation mounts before the editor. Keep session controls next to the document. -->
    <Teleport defer to="#nav-editor-actions" :disabled="chatMode !== 'idle'">
      <MarkdownEditorBottomBar
        v-if="showBottomBar"
        :chat-mode="chatMode"
        :is-busy="isBusy"
        :is-chat-sunk="isChatSunk"
        :is-file-sunk="isFileSunk"
        @toggle-chat="runAction(toggleChat)"
        @start-chat-file="runAction(startChatFile)"
        @regenerate="onRegenerate"
        @mark-concept="onMarkConcept"
      />
    </Teleport>
  </div>
</template>

<script setup lang="ts">
import { insertImages } from './MarkdownEditorImages'
import { useKnobDispatch } from '../../composables/useKnobDispatch'
import { EditorContent } from '@tiptap/vue-3'
import FileUploadArea from '../ai/FileUploadArea.vue'
import GlassWrapper from '../ui/GlassWrapper.vue'
import MarkdownEditorConversing from './MarkdownEditorConversing.vue'
import MarkdownEditorBottomBar from './MarkdownEditorBottomBar.vue'
import MarkdownEditorFileChoice from './MarkdownEditorFileChoice.vue'
import { createMarkdownEditorContext } from './MarkdownEditorContext'
import { useMarkdownEditorChatDoc } from './MarkdownEditorChatDoc'
import { useMarkdownEditorSave } from './MarkdownEditorSave'
import { useMarkdownEditorChat } from './MarkdownEditorChat'
import { useMarkdownEditorChatToggle } from './MarkdownEditorChatToggle'
import { useMarkdownEditorConcept } from './MarkdownEditorConcept'
import { useMarkdownEditorFile } from './MarkdownEditorFile'
import { createMarkdownEditorHandlers } from './MarkdownEditorPaste'
import { createMarkdownEditorEditor } from './MarkdownEditorEditor'
import { useMarkdownEditorWatchers } from './MarkdownEditorWatchers'
import 'highlight.js/styles/github.css'
import 'katex/dist/katex.min.css'

const ctx = createMarkdownEditorContext()
function chooseImages(event: Event) {
  const input = event.target as HTMLInputElement
  const files = Array.from(input.files ?? [])
  input.value = ''
  void insertImages(ctx, files)
}
const doc = useMarkdownEditorChatDoc(ctx)
const save = useMarkdownEditorSave(ctx)
const chat = useMarkdownEditorChat(ctx, doc, save)
const toggle = useMarkdownEditorChatToggle(ctx, doc, save)
const concept = useMarkdownEditorConcept(ctx, doc)
const file = useMarkdownEditorFile(ctx, doc, save)
const handlers = createMarkdownEditorHandlers(ctx, chat)
const editor = createMarkdownEditorEditor(ctx, handlers)
useMarkdownEditorWatchers(ctx, { save, editor, onCinemaChatMode: toggle.onCinemaChatMode })

// Template bindings
const {
  t,
  activeNode,
  sameNameNodePaths,
  chatMode,
  pendingFile,
  errorMessage,
  userInput,
  isBusy,
  canSend,
  progressPercent,
  isChatSunk,
  isFileSunk,
  showBottomBar,
  currentKpIndex,
  totalKp,
  isCompleted,
  currentSubTopic,
  markedConceptNames,
  mentionedConcepts,
  integrityIssueText,
  saveConflict,
} = ctx

const { onFileUploaded, onFileRemoved, fillContentFromFile, startLineByLineChat, cancelFileUpload } = file
const { onConceptClick, onRegenerate, onMarkConcept } = concept
const { toggleChat, startChatFile } = toggle
const { compactMode, isCompactLayout } = useKnobDispatch()

function runAction(action: () => Promise<void>) {
  if (chatMode.value === 'idle' && isCompactLayout.value) {
    compactMode.value = 'content'
  }
  void action()
}
const { onSkipTurn, onEndConversation, sendAnswer, onConvKeydown } = chat
const { resolveConflictKeepMine, resolveConflictTakeServer } = save
</script>

<style scoped src="./MarkdownEditor.1.css"></style>
<style scoped src="./MarkdownEditor.2.css"></style>
<style scoped src="./MarkdownEditor.3.css"></style>
<style scoped src="./MarkdownEditor.4.css"></style>

<style scoped>
.insert-picture {
  position: relative;
  display: grid;
  place-items: center;
  margin-left: auto;
  width: 36px;
  height: 36px;
  flex: none;
  border-radius: 10px;
  opacity: .72;
}
.insert-picture:hover, .insert-picture:focus-within {
  opacity: 1;
  background: rgb(128 128 128 / 16%);
}
.insert-picture input {
  position: absolute;
  inset: 0;
  width: 100%;
  height: 100%;
  opacity: 0;
  cursor: pointer;
}
.editor-input :deep(.editor-prose img) {
  display: block;
  max-width: 100%;
  height: auto;
  margin: .75em auto;
}
.editor-input :deep(img.ProseMirror-selectednode) {
  outline: 2px solid currentColor;
}
</style>
