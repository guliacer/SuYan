/** Public, localized UI messages. Never display server exceptions or credentials. */
export const gallerySubmissionErrorMessages = {
  GALLERY_TITLE_REQUIRED: "请填写投稿标题，提示词可以留空。",
  GALLERY_INPUT_INVALID: "投稿内容无效，请检查标题和提示词长度。",
  GALLERY_AUTH_REQUIRED: "请先登录账号后投稿。",
  GALLERY_CONTRIBUTOR_REQUIRED: "投稿资格尚未开通，请在画廊申请资格。",
  GALLERY_ITEM_NOT_FOUND: "当前素材已不存在，请重新打开效果图。",
  GALLERY_IMAGE_MISSING: "当前效果图文件不存在，请检查素材目录。",
  GALLERY_IMAGE_INVALID: "当前效果图无法解码，请选择有效图片。",
  GALLERY_IMAGE_TOO_LARGE: "投稿图片不能超过 5 MB，请先使用图像压缩工具压缩后再投稿。",
  GALLERY_REFERENCE_IMAGE_MISSING: "投稿参考图文件不存在，请检查参考图后重试。",
  GALLERY_REFERENCE_IMAGE_INVALID: "投稿参考图无法解码，请选择有效图片。",
  GALLERY_REFERENCE_IMAGE_TOO_LARGE: "投稿参考图不能超过 5 MB，请先使用图像压缩工具压缩后再投稿。",
  GALLERY_REFERENCE_MEDIA_UNSUPPORTED: "投稿参考图仅支持图片，视频或音频参考素材暂不支持。",
  GALLERY_REFERENCE_TOO_MANY: "投稿最多支持 12 张参考图，请减少参考图后再试。",
  GALLERY_DUPLICATE_SUBMISSION: "这张图像及标题、提示词内容与此前成功投稿完全一致，已拦截重复投稿。",
  GALLERY_SUBMISSION_COOLDOWN: "同一提示词组 2 分钟内只能投稿一次，请稍后再试。",
  GALLERY_SUBMISSION_PENDING: "同一提示词组已有投稿正在处理或结果待确认，请稍后查看画廊状态再试。",
  GALLERY_SUBMISSION_GUARD_UNAVAILABLE: "投稿防重复校验暂不可用，本次未提交，请稍后重试。",
  GALLERY_MEDIA_UNSUPPORTED: "仅支持投稿当前效果图，视频或音频暂不支持。",
  GALLERY_NETWORK_ERROR: "画廊连接失败，请检查网络后重试。",
  GALLERY_TIMEOUT: "投稿请求超时，请在画廊确认是否已收到。",
  GALLERY_API_UNAVAILABLE: "画廊投稿接口尚未开放，请稍后重试。",
  GALLERY_RESPONSE_INVALID: "投稿结果暂未确认，请先到画廊查看，避免重复投稿。",
  GALLERY_SUBMISSION_FAILED: "投稿失败，请稍后重试。",
  GALLERY_SUBMISSION_IN_PROGRESS: "当前效果图正在投稿，请等待完成。",
} as const;

export function getGallerySubmissionErrorMessage(code: string): string {
  return gallerySubmissionErrorMessages[code as keyof typeof gallerySubmissionErrorMessages]
    ?? gallerySubmissionErrorMessages.GALLERY_SUBMISSION_FAILED;
}
