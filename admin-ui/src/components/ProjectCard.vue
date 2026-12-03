<script setup lang="ts">
import { computed, ref } from 'vue'
import { api } from '../api'
import { toast } from '../composables/useToast'
import { fmtDate } from '../utils/format'

export interface Project {
  publicKey: string
  name: string
  isActive: boolean
  allowedOrigins?: string[]
  telegramChatId?: string
  telegramEnabled?: boolean
  telegramConfigured?: boolean
  uploadToken?: string | null
}

interface SourcemapRelease {
  release: string
  files: number
  size: number
  uploaded_at: string
}

const props = defineProps<{ project: Project }>()
const emit = defineEmits<{ logs: [key: string, name: string] }>()

const tgChat = ref(props.project.telegramChatId || '')
const tgEnabled = ref(!!props.project.telegramEnabled)
const uploadToken = ref(props.project.uploadToken || '')
const releases = ref<SourcemapRelease[] | null>(null)

const projectPath = computed(
  () => `/account/projects/${encodeURIComponent(props.project.publicKey)}`,
)

// CI step: release MUST equal the appVersion the app reports at runtime, or
// stacks won't match their maps. Token comes from a CI secret, not the snippet.
const ciSnippet = computed(
  () => `# vite.config: build: { sourcemap: 'hidden' }
# CI secret: OBSERVER_UPLOAD_TOKEN=<upload token>
RELEASE=$(node -p "require('./package.json').version")  # = appVersion
for f in dist/assets/*.map; do
  curl -fsS -X POST \\
    "${location.origin}/v1/sourcemaps?release=$RELEASE&file=$(basename "$f")" \\
    -H "Authorization: Bearer $OBSERVER_UPLOAD_TOKEN" \\
    --data-binary @"$f"
done
rm dist/assets/*.map  # don't ship maps to users`,
)

const originsText = computed(() =>
  props.project.allowedOrigins?.length
    ? props.project.allowedOrigins.join(', ')
    : '',
)

const snippet = computed(() => {
  const endpoint = `${location.origin}/v1/ingest`
  return `// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['nuxt-error-tracker'],
  errorTracker: {
    endpoint: '${endpoint}',
    publicKey: '${props.project.publicKey}',
  },
})`
})

function copyKey() {
  navigator.clipboard
    .writeText(props.project.publicKey)
    .then(() => toast('Key copied'))
}
function copyConfig() {
  navigator.clipboard
    .writeText(snippet.value)
    .then(() => toast('Config copied'))
}
function copyToken() {
  navigator.clipboard
    .writeText(uploadToken.value)
    .then(() => toast('Upload token copied'))
}
function copyCi() {
  navigator.clipboard
    .writeText(ciSnippet.value)
    .then(() => toast('CI step copied'))
}
async function rotateToken() {
  if (!confirm('Issue a new upload token? The current one stops working.'))
    return
  try {
    const r = await api<{ uploadToken: string }>(
      'POST',
      `${projectPath.value}/upload-token/rotate`,
    )
    uploadToken.value = r.uploadToken
    toast('New upload token issued')
  } catch (e) {
    toast((e as Error).message, true)
  }
}
async function loadReleases() {
  try {
    releases.value = await api<SourcemapRelease[]>(
      'GET',
      `${projectPath.value}/sourcemaps`,
    )
  } catch (e) {
    toast((e as Error).message, true)
  }
}
async function deleteRelease(release: string) {
  if (!confirm(`Delete source maps of release ${release}?`)) return
  try {
    await api(
      'DELETE',
      `${projectPath.value}/sourcemaps/${encodeURIComponent(release)}`,
    )
    toast('Release maps deleted')
    loadReleases()
  } catch (e) {
    toast((e as Error).message, true)
  }
}
const fmtSize = (n: number) =>
  n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`

async function saveTelegram() {
  try {
    await api(
      'PATCH',
      `/account/projects/${encodeURIComponent(props.project.publicKey)}`,
      {
        telegramChatId: tgChat.value.trim(),
        telegramEnabled: tgEnabled.value,
      },
    )
    toast('Telegram saved')
  } catch (e) {
    toast((e as Error).message, true)
  }
}
async function testTelegram() {
  try {
    const r = await api<{ ok: boolean; reason?: string }>(
      'POST',
      `/account/projects/${encodeURIComponent(props.project.publicKey)}/telegram/test`,
    )
    toast(
      r.ok ? 'Test sent ✅' : `Test failed: ${r.reason || 'unknown'}`,
      !r.ok,
    )
  } catch (e) {
    toast((e as Error).message, true)
  }
}
</script>

<template>
  <div class="proj">
    <div class="proj-head">
      <span class="name">{{ project.name }}</span>
      <span v-if="!project.isActive" style="font-size: 12px">inactive</span>
      <button class="ghost" @click="emit('logs', project.publicKey, project.name)">Logs</button>
    </div>
    <div class="key">
      <code>{{ project.publicKey }}</code>
      <button class="ghost" style="padding: 4px 10px; font-size: 12px" @click="copyKey">Copy key</button>
    </div>
    <div class="muted" style="font-size: 12px">
      Origins:
      <template v-if="originsText">{{ originsText }}</template>
      <span v-else class="muted">any origin</span>
    </div>

    <div class="snip-head">
      <span>Paste into your Nuxt app</span>
      <button class="ghost" style="padding: 3px 10px; font-size: 11px" @click="copyConfig">Copy config</button>
    </div>
    <pre>{{ snippet }}</pre>

    <div class="tg">
      <div class="snip-head">
        <span>Source maps</span>
        <button class="ghost" style="padding: 3px 10px; font-size: 11px" @click="copyCi">Copy CI step</button>
      </div>
      <div class="muted" style="font-size: 11px; margin: 2px 0 8px">
        Upload maps from CI after each build — production stacks are shown de-minified.
        Release must match the app version the app reports.
      </div>
      <div class="key">
        <code>{{ uploadToken ? `${uploadToken.slice(0, 7)}…${uploadToken.slice(-4)}` : '—' }}</code>
        <button class="ghost" style="padding: 4px 10px; font-size: 12px" :disabled="!uploadToken" @click="copyToken">Copy upload token</button>
        <button class="ghost" style="padding: 4px 10px; font-size: 12px" @click="rotateToken">Rotate</button>
        <button class="ghost" style="padding: 4px 10px; font-size: 12px" @click="loadReleases">Releases</button>
      </div>
      <pre>{{ ciSnippet }}</pre>
      <table v-if="releases" style="font-size: 12px">
        <thead><tr><th>Release</th><th>Files</th><th>Size</th><th>Uploaded</th><th></th></tr></thead>
        <tbody>
          <tr v-if="!releases.length"><td colspan="5" class="empty">No source maps uploaded yet.</td></tr>
          <tr v-for="r in releases" :key="r.release">
            <td><code>{{ r.release }}</code></td>
            <td>{{ r.files }}</td>
            <td>{{ fmtSize(r.size) }}</td>
            <td class="muted">{{ fmtDate(r.uploaded_at) }}</td>
            <td><button class="ghost" style="padding: 2px 8px; font-size: 11px" @click="deleteRelease(r.release)">Delete</button></td>
          </tr>
        </tbody>
      </table>
    </div>

    <div class="tg">
      <div class="snip-head">
        <span>Telegram notifications</span>
        <span
          v-if="!project.telegramConfigured"
          class="muted"
          style="font-size: 11px; text-transform: none"
        >
          bot not set up on server
        </span>
      </div>
      <div class="muted" style="font-size: 11px; margin: 2px 0 8px">
        Add the bot to your chat/group, then paste the chat id. New errors get pushed there.
      </div>
      <div class="row" style="align-items: center">
        <div style="flex: 2">
          <label>Chat id</label>
          <input v-model="tgChat" type="text" placeholder="e.g. -1001234567890" />
        </div>
        <label style="display: flex; align-items: center; gap: 6px; flex: 0 0 auto; margin-top: 16px">
          <input v-model="tgEnabled" type="checkbox" style="width: auto" /> Enabled
        </label>
        <div style="flex: 0 0 auto; margin-top: 16px">
          <button class="ghost" @click="saveTelegram">Save</button>
        </div>
        <div style="flex: 0 0 auto; margin-top: 16px">
          <button class="ghost" @click="testTelegram">Send test</button>
        </div>
      </div>
    </div>
  </div>
</template>
