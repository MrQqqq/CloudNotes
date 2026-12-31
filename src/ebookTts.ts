export const ttsRates = [0.75, 1, 1.25, 1.5, 1.75, 2] as const
export type TtsRate = (typeof ttsRates)[number]

export type TtsVoice = { id: string; name: string; lang: string }

export function speechAvailable() {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
}

export function listVoices(): TtsVoice[] {
  if (!speechAvailable()) return []
  return speechSynthesis.getVoices().map((voice) => ({
    id: voice.voiceURI,
    name: voice.name,
    lang: voice.lang,
  }))
}

export function preferredVoice(voices: TtsVoice[], saved?: string | null) {
  if (saved && voices.some((voice) => voice.id === saved)) return saved
  return (
    voices.find((voice) => /^zh(-|_)?CN/i.test(voice.lang))?.id ||
    voices.find((voice) => /^zh/i.test(voice.lang))?.id ||
    voices[0]?.id ||
    ''
  )
}

export function chapterParagraphs(text: string) {
  return text.split('\n').map((paragraph, index) => ({ index, text: paragraph.trim() })).filter((item) => item.text)
}

export function nextParagraph(text: string, current: number) {
  const paragraphs = chapterParagraphs(text)
  return paragraphs.find((item) => item.index > current) || null
}

export function speakParagraph(
  text: string,
  options: { rate: number; voiceId?: string; onend?: () => void; onerror?: () => void },
) {
  if (!speechAvailable()) throw Error('当前环境暂不支持语音朗读')
  const utterance = new SpeechSynthesisUtterance(text)
  utterance.rate = Math.min(2, Math.max(0.75, options.rate))
  utterance.lang = 'zh-CN'
  const voice = speechSynthesis.getVoices().find((item) => item.voiceURI === options.voiceId)
  if (voice) utterance.voice = voice
  utterance.onend = () => options.onend?.()
  utterance.onerror = () => options.onerror?.()
  speechSynthesis.cancel()
  speechSynthesis.speak(utterance)
  return utterance
}

export function pauseSpeech() {
  if (speechAvailable()) speechSynthesis.pause()
}

export function resumeSpeech() {
  if (speechAvailable()) speechSynthesis.resume()
}

export function stopSpeech() {
  if (speechAvailable()) speechSynthesis.cancel()
}
