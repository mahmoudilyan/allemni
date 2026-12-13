import type {
  AiStatusDTO,
  CreatePlanResultDTO,
  PlanDraftDTO,
  PlanEstimateDTO,
  AppStateDTO,
  ClipDTO,
  ExerciseResultDTO,
  FreeSourceDTO,
  LanguageOptionDTO,
  LibrarySearchDTO,
  MemoryDTO,
  MemoryHitDTO,
  NodeMediaDTO,
  NoteDTO,
  PairingCodeDTO,
  PhoneStatusDTO,
  PlacementStepDTO,
  PlanDTO,
  PlanSetupDTO,
  TodayDTO,
  PracticeDTO,
  ProgressDTO,
  QuickCheckDTO,
  QuickCheckResultDTO,
  RoadmapDTO,
  SearchModelDTO,
  SentenceDTO,
  SessionDTO,
  SourceDTO,
  GoogleVoiceDTO,
  AvatarSessionDTO,
  AvatarSettingsDTO,
  LessonAnswerDTO,
  GuruDTO,
  GuruGreetingDTO,
  SpeakDTO,
  TalkReplyDTO,
  TalkStartDTO,
  TaskCheckDTO,
  TaskReportResultDTO,
  TranscribeDTO,
  UpdateStatusDTO,
  UserDTO,
  VoiceOptionDTO,
  VoiceSettingsDTO,
  VoiceStatusDTO,
  WatchFeedDTO,
  WatchItemDTO,
  WeeklyReviewDTO,
  WordDTO,
} from './dto'
import type {
  AddWebPageInput,
  AddSuggestedChannelsInput,
  AddYouTubeInput,
  AiConnectionInput,
  AnswerPlacementInput,
  AnswerQuickCheckInput,
  ArchiveNoteInput,
  CompleteNewNodeInput,
  CompleteSessionInput,
  CopyGuruInput,
  CreateGuruInput,
  CreatePlanInput,
  DraftPlanInput,
  MakePlanInput,
  MovePlanInput,
  DismissUpdateInput,
  OpenUpdateInput,
  PlanDraftIdInput,
  DecideSuggestionInput,
  EndTalkInput,
  FindClipsInput,
  FindSentencesInput,
  FreeSourceIdInput,
  GetMemoryInput,
  ListPlanDraftsInput,
  GetPracticeInput,
  GreetGuruInput,
  GuruIdInput,
  GetWatchFeedInput,
  LookupWordInput,
  OnboardingInput,
  ListPlansInput,
  NodeMediaInput,
  PlanIdInput,
  PlanRefInput,
  PreviewGoogleVoiceInput,
  PreviewGuruVoiceInput,
  PreviewVoiceInput,
  RemoveSourceInput,
  RevokeDeviceInput,
  SaveElevenLabsKeyInput,
  SaveGoogleKeyInput,
  SearchLibraryInput,
  SearchMemoryInput,
  SendTalkInput,
  SetLocaleInput,
  SetPhoneAccessInput,
  SetPlanGuruInput,
  SetVoiceSettingsInput,
  SetAvatarSettingsInput,
  SaveSimliKeyInput,
  AskLessonInput,
  SettingsInput,
  SpeakInput,
  StartQuickCheckInput,
  StartTalkInput,
  StartTaskCheckInput,
  SubmitExerciseInput,
  SubmitReviewInput,
  SubmitTaskReportInput,
  TranscribeInput,
  UpdateGuruInput,
  UpdateNoteInput,
  UpdatePlanInput,
} from './schemas'

export interface AllemniApi {
  getAppState(): Promise<AppStateDTO>
  completeOnboarding(i: OnboardingInput): Promise<AppStateDTO>
  setLocale(i: SetLocaleInput): Promise<UserDTO>
  updateSettings(i: SettingsInput): Promise<UserDTO>
  getRoadmap(): Promise<RoadmapDTO>
  startSession(): Promise<SessionDTO>
  submitReview(i: SubmitReviewInput): Promise<{ duplicate: boolean; nextDue: string }>
  completeNewNode(i: CompleteNewNodeInput): Promise<{ cardsCreated: number }>
  getProgress(): Promise<ProgressDTO>

  getAiStatus(): Promise<AiStatusDTO>
  configureAi(i: AiConnectionInput): Promise<AiStatusDTO>
  testAi(): Promise<AiStatusDTO>

  startPlacement(): Promise<PlacementStepDTO>
  answerPlacement(i: AnswerPlacementInput): Promise<PlacementStepDTO>
  startQuickCheck(i: StartQuickCheckInput): Promise<QuickCheckDTO>
  answerQuickCheck(i: AnswerQuickCheckInput): Promise<QuickCheckResultDTO>

  getPractice(i: GetPracticeInput): Promise<PracticeDTO>
  submitExercise(i: SubmitExerciseInput): Promise<ExerciseResultDTO>

  startTalk(i: StartTalkInput): Promise<TalkStartDTO>
  sendTalk(i: SendTalkInput): Promise<TalkReplyDTO>
  endTalk(i: EndTalkInput): Promise<{ summarized: boolean }>

  startTaskCheck(i: StartTaskCheckInput): Promise<TaskCheckDTO>
  submitTaskReport(i: SubmitTaskReportInput): Promise<TaskReportResultDTO>

  completeSession(i: CompleteSessionInput): Promise<{ summarized: boolean }>
  getWeeklyReview(): Promise<WeeklyReviewDTO>
  decideSuggestion(i: DecideSuggestionInput): Promise<WeeklyReviewDTO>

  listNotes(): Promise<NoteDTO[]>
  updateNote(i: UpdateNoteInput): Promise<NoteDTO>
  archiveNote(i: ArchiveNoteInput): Promise<{ archived: boolean }>
  /** The exact learner-context block the tutor receives. */
  getTutorContextPreview(): Promise<string>

  speak(i: SpeakInput): Promise<SpeakDTO>
  getVoiceStatus(): Promise<VoiceStatusDTO>
  transcribe(i: TranscribeInput): Promise<TranscribeDTO>
  /** Starts the speech model download; a second call while it runs is a no-op. Progress arrives as `stt.download` events. */
  downloadSttModel(): Promise<VoiceStatusDTO>
  cancelSttDownload(): Promise<VoiceStatusDTO>
  getVoiceSettings(): Promise<VoiceSettingsDTO>
  /** Choosing ElevenLabs or Google needs that provider's saved key; without one it is `invalid_input`. */
  setVoiceSettings(i: SetVoiceSettingsInput): Promise<VoiceSettingsDTO>
  /** Checks the key with ElevenLabs first; a key it does not accept is never stored (`invalid_input` 'bad_key'). */
  saveElevenLabsKey(i: SaveElevenLabsKeyInput): Promise<VoiceSettingsDTO>
  /** Removes the key; goes back to the Mac voice only if ElevenLabs was the chosen voice. */
  clearElevenLabsKey(): Promise<VoiceSettingsDTO>
  /** Turkish voices from the ElevenLabs library, then the learner's own. */
  listElevenLabsVoices(): Promise<VoiceOptionDTO[]>
  /** A short Turkish line in that voice, synthesized and cached like any clip. */
  previewVoice(i: PreviewVoiceInput): Promise<SpeakDTO>
  /**
   * Checks the key by listing voices first, and stores nothing it refuses: `invalid_input` 'bad_key' or 'api_disabled',
   * `not_ready` 'offline'. A key over its quota is saved. Then chooses Google, keeping a voice already chosen.
   */
  saveGoogleKey(i: SaveGoogleKeyInput): Promise<VoiceSettingsDTO>
  /** Removes the Google key and voice; goes back to the Mac voice only if Google was the chosen voice. */
  clearGoogleKey(): Promise<VoiceSettingsDTO>
  /** Turkish Google voices, Chirp3-HD first; empty without a key or when Google cannot be reached. */
  listGoogleVoices(): Promise<GoogleVoiceDTO[]>
  /** A short Turkish line in that Google voice at the learner's speed, synthesized and cached like any clip. */
  previewGoogleVoice(i: PreviewGoogleVoiceInput): Promise<SpeakDTO>

  getAvatarSettings(): Promise<AvatarSettingsDTO>
  /** Turning the tutor on needs a saved Simli key; without one it is `invalid_input`. */
  setAvatarSettings(i: SetAvatarSettingsInput): Promise<AvatarSettingsDTO>
  /** Checks the key with Simli first; a key it refuses is never stored (`invalid_input` 'bad_key'). Turns the tutor on. */
  saveSimliKey(i: SaveSimliKeyInput): Promise<AvatarSettingsDTO>
  /** Removes the key and turns the tutor off. */
  clearSimliKey(): Promise<AvatarSettingsDTO>
  /**
   * A fresh Simli session token for the chosen face. `not_ready` 'disabled' when the tutor is off;
   * `not_ready` 'offline'; `invalid_input` 'bad_key', 'quota' or 'face' when Simli refuses.
   */
  startAvatarSession(): Promise<AvatarSessionDTO>
  /** The Guru answers a question about a lesson's topic. `not_ready` 'ai_off' without AI; `not_ready` 'budget' past the day's budget. */
  askLesson(i: AskLessonInput): Promise<LessonAnswerDTO>

  getPhoneStatus(): Promise<PhoneStatusDTO>
  setPhoneAccess(i: SetPhoneAccessInput): Promise<PhoneStatusDTO>
  createPairingCode(): Promise<PairingCodeDTO>
  revokeDevice(i: RevokeDeviceInput): Promise<PhoneStatusDTO>

  /** Unarchived plans in the learner's order; archived ones too when asked. */
  listPlans(i?: ListPlansInput): Promise<PlanDTO[]>
  listLanguages(): Promise<LanguageOptionDTO[]>
  /** `next: 'placement'` means the placement test should run now, against the new (active) plan. */
  createPlan(i: CreatePlanInput): Promise<CreatePlanResultDTO>
  setActivePlan(i: PlanIdInput): Promise<PlanDTO[]>
  /** Archiving the active plan makes the first remaining plan in the learner's order active, or none. */
  archivePlan(i: PlanIdInput): Promise<PlanDTO[]>
  /** A new target level never removes evidence, cards or mastery. Returns the unarchived plans. */
  updatePlan(i: UpdatePlanInput): Promise<PlanDTO[]>
  /** The plan comes back, and becomes active when no plan is. */
  unarchivePlan(i: PlanIdInput): Promise<PlanDTO[]>
  /** Removes the plan's summaries, memory and own materials; what was learned belongs to the language and stays. */
  deletePlan(i: PlanIdInput): Promise<PlanDTO[]>

  /** The active plan's own sources plus the shared ones of its language. */
  listSources(): Promise<SourceDTO[]>
  /** Opens the file dialog (.txt .md .srt .vtt .pdf, at most 20 MB each); an empty list means it was cancelled. */
  addFiles(): Promise<SourceDTO[]>
  addWebPage(i: AddWebPageInput): Promise<SourceDTO>
  /** A channel, playlist or video; captions only, fetched by the Mac's own yt-dlp. */
  addYouTube(i: AddYouTubeInput): Promise<SourceDTO>
  /**
   * Adds the suggested channels not added yet (failed ones again), captions a person wrote only.
   * Without yt-dlp the channels are listed as failed 'yt_dlp_missing' and the call is `not_ready` 'yt_dlp_missing'.
   */
  addSuggestedChannels(i?: AddSuggestedChannelsInput): Promise<SourceDTO[]>
  removeSource(i: RemoveSourceInput): Promise<SourceDTO[]>
  getFreeSources(): Promise<FreeSourceDTO[]>
  /** Starts the download; progress arrives as `library.progress` events. */
  installFreeSource(i: FreeSourceIdInput): Promise<FreeSourceDTO[]>
  cancelFreeSource(i: FreeSourceIdInput): Promise<FreeSourceDTO[]>
  /** Opens a folder dialog for a Common Voice download already on the Mac; it is never copied off it. */
  addCommonVoice(): Promise<SourceDTO>
  searchLibrary(i: SearchLibraryInput): Promise<LibrarySearchDTO>
  findClips(i: FindClipsInput): Promise<ClipDTO[]>
  findSentences(i: FindSentencesInput): Promise<SentenceDTO[]>
  lookupWord(i: LookupWordInput): Promise<WordDTO>
  getSearchModelStatus(): Promise<SearchModelDTO>
  /** Progress arrives as `embed.download` events; a second call while it runs is a no-op. */
  downloadSearchModel(): Promise<SearchModelDTO>
  cancelSearchModelDownload(): Promise<SearchModelDTO>
  /** The active plan's memory; with `guruId`, the memory of that Guru's plan. */
  getMemory(i?: GetMemoryInput): Promise<MemoryDTO>
  searchMemory(i: SearchMemoryInput): Promise<MemoryHitDTO[]>

  /** The background setup of the active plan, or of `planId`; null without that plan or before it has one. Progress arrives as `plan.setup` events. */
  getPlanSetup(i?: PlanRefInput): Promise<PlanSetupDTO | null>
  /** Runs the failed steps of the active plan, or of `planId`, again, then matches clips again. */
  retryPlanSetup(i?: PlanRefInput): Promise<PlanSetupDTO | null>

  /** The active plan's matched clips: topics being learned first, then mastered ones to review, then what comes next. */
  getWatchFeed(i: GetWatchFeedInput): Promise<WatchFeedDTO>
  /** One clip of a learning or mastered topic of the active plan, or of `planId`, the same all day; null when there is none. */
  getPhraseOfTheDay(i?: PlanRefInput): Promise<WatchItemDTO | null>

  /** The topic's clips and sentences the plan's matcher stored, best first; empty until matching has run. */
  getLessonMedia(i: NodeMediaInput): Promise<NodeMediaDTO>
  /** The topic's stored picks searched again more deeply: up to 8 clips, at most one per video. */
  getTopicMedia(i: NodeMediaInput): Promise<NodeMediaDTO>

  /** The presets in shipped order, then the learner's own Gurus, newest first. */
  listGurus(): Promise<GuruDTO[]>
  /** `not_found` for another learner's or an unknown Guru. */
  getGuru(i: GuruIdInput): Promise<GuruDTO>
  /** A Guru of the learner's own; at most 50 (`invalid_input` 'too_many'). */
  createGuru(i: CreateGuruInput): Promise<GuruDTO>
  /** A preset takes `voice` only; anything else is `invalid_input` 'preset' (copy it to change it). */
  updateGuru(i: UpdateGuruInput): Promise<GuruDTO>
  /** A learner's copy of a preset, which preset updates never touch; `movePlans` moves that preset's plans to it. Presets only ('not_preset'). */
  copyGuru(i: CopyGuruInput): Promise<GuruDTO>
  /** Presets cannot be deleted ('preset'); a deleted Guru's plans go back to Ahmet. Returns the Gurus left. */
  deleteGuru(i: GuruIdInput): Promise<GuruDTO[]>
  /** Progress is never touched. The Guru must speak the plan's language (`invalid_input` 'language'). Returns the unarchived plans. */
  setPlanGuru(i: SetPlanGuruInput): Promise<PlanDTO[]>
  /** A short line in that voice, synthesized and cached like any clip. */
  previewGuruVoice(i: PreviewGuruVoiceInput): Promise<SpeakDTO>
  /** How a Guru being made would greet the learner. */
  greetGuru(i: GreetGuruInput): Promise<GuruGreetingDTO>

  /** What writing this plan would cost and take; makes no AI call. */
  estimatePlan(i: DraftPlanInput): Promise<PlanEstimateDTO>
  /** Starts writing a plan in the background; `invalid_input` 'over_budget' or 'not_configured' before any AI call. */
  draftPlan(i: DraftPlanInput): Promise<PlanDraftDTO>
  /** Drafts being written, ready or failed; no cancelled ones and no later rungs of made plans. With `planId`: that plan's later rung being written. */
  listPlanDrafts(i?: ListPlanDraftsInput): Promise<PlanDraftDTO[]>
  getPlanDraft(i: PlanDraftIdInput): Promise<PlanDraftDTO>
  /** Stops the AI call in flight; no later call is made. */
  cancelPlanDraft(i: PlanDraftIdInput): Promise<PlanDraftDTO>
  /** "Write it again" on a ready draft (keeping its sources), or "Continue" a failed one from the failed step. */
  rewritePlanDraft(i: PlanDraftIdInput): Promise<PlanDraftDTO>
  discardPlanDraft(i: PlanDraftIdInput): Promise<void>
  /** Makes a ready draft a plan, as `createPlan` would. */
  makePlanFromDraft(i: MakePlanInput): Promise<CreatePlanResultDTO>
  /** Writes the plan's next unwritten rung now. Returns the unarchived plans. */
  writeNextRung(i: PlanIdInput): Promise<PlanDTO[]>

  /** Every unarchived plan in the learner's order, with whether it is on today, its due cards, its steps and next day. Changes nothing. */
  getToday(): Promise<TodayDTO>
  /** Swaps the plan with its neighbour in the learner's order. Returns the unarchived plans. */
  movePlan(i: MovePlanInput): Promise<PlanDTO[]>

  /** The newer release main last found on GitHub (packaged app only: on launch, then every 24 hours). Makes no request. */
  getUpdateStatus(): Promise<UpdateStatusDTO>
  /** Opens that release's DMG or its notes in the browser; main checks the URL is on github.com. `not_found` without a newer release. */
  openUpdate(i: OpenUpdateInput): Promise<void>
  /** Hides the notice until a version later than `version` is out. */
  dismissUpdate(i: DismissUpdateInput): Promise<UpdateStatusDTO>
  /** Starts downloading the newer release in the background, when `install.state` is `idle` or `failed`; returns at once. `not_found` without one, `not_ready` when it can only be downloaded by hand. */
  installUpdate(): Promise<UpdateStatusDTO>
  /** Quits, swaps in the downloaded app and opens it, when `install.state` is `ready`. `not_ready` otherwise. */
  restartToUpdate(): Promise<void>
}
