export type FeedbackMessage = {
  id: string;
  feedbackId: string;
  title: string;
  body: string;
  createdAt: string;
  readAt: string | null;
};

export type FeedbackInboxSnapshot = {
  messages: FeedbackMessage[];
  unreadCount: number;
};

export type FeedbackReadMessageResult = {
  message: FeedbackMessage;
  unreadCount: number;
};

export type FeedbackDraftAttachment = {
  id: string;
  fileName: string;
  mimeType: "application/zip" | "text/plain";
  size: number;
  kind: "log";
};

export type FeedbackDraftResult = {
  draftId: string;
  feedbackUrl: string;
  expiresAt: string;
  attachments: FeedbackDraftAttachment[];
};
