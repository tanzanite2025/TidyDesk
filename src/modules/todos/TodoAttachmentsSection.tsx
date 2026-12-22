import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Crop,
  Download,
  ExternalLink,
  FilePlus2,
  FileText,
  Image as ImageIcon,
  ImagePlus,
  Loader2,
  Maximize2,
  Paperclip,
  Scissors,
  Smartphone,
  Star,
  Trash2,
  UploadCloud
} from 'lucide-react';
import { getNativeCapabilities } from '../../native/native-client';
import type {
  TodoAttachment,
  TodoAttachmentFocalPoint,
  TodoAttachmentPreviewMode
} from '../../types/todo';
import {
  TODO_DOCUMENT_FILE_ACCEPT,
  attachmentImageStyle,
  extractFileExtension,
  formatBytes,
  formatOrientationLabel,
  getFileExtensionBadgeMeta,
  isAttachmentContainMode
} from './mediaUtils';
import { TodoLightboxModal } from './TodoLightboxModal';

type MediaTab = 'image' | 'file';

interface TodoAttachmentsSectionProps {
  attachments: TodoAttachment[];
  coverAttachmentId: string | null;
  isUploading: boolean;
  compact?: boolean;
  title?: string;
  onActivateTarget?: () => void;
  onOpenCamera: () => void;
  onStartSnip: () => void;
  onPickImage: () => void;
  onPickFile?: () => void;
  onPreviewFile?: (attachment: TodoAttachment) => void;
  onOpenOrDownloadFile?: (attachment: TodoAttachment) => void | Promise<void>;
  onUploadFiles: (files: FileList | File[]) => void | Promise<void>;
  onSetCover: (attachmentId: string | null) => void;
  onUpdateMeta: (
    attachmentId: string,
    patch: { focalPoint?: TodoAttachmentFocalPoint; previewMode?: TodoAttachmentPreviewMode }
  ) => void;
  onDeleteAttachment: (attachmentId: string) => void;
}

/**
 * Layered media & document attachments workspace: tabs for images and office/archive files,
 * upload dropzone, thumbnail gallery with framing controls, file list with download/open, and lightbox.
 */
export const TodoAttachmentsSection: React.FC<TodoAttachmentsSectionProps> = ({
  attachments,
  coverAttachmentId,
  isUploading,
  compact = false,
  title,
  onActivateTarget,
  onOpenCamera,
  onStartSnip,
  onPickImage,
  onPickFile,
  onPreviewFile,
  onOpenOrDownloadFile,
  onUploadFiles,
  onSetCover,
  onUpdateMeta,
  onDeleteAttachment
}) => {
  const [activeTab, setActiveTab] = useState<MediaTab>('image');
  const [previewIndex, setPreviewIndex] = useState<number | null>(null);
  const [isDragOver, setIsDragOver] = useState(false);
  const [brokenSrcs, setBrokenSrcs] = useState<Record<string, true>>({});
  const [openingAttachmentId, setOpeningAttachmentId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const documentInputRef = useRef<HTMLInputElement | null>(null);
  const mobileCameraInputRef = useRef<HTMLInputElement | null>(null);
  const capabilities = getNativeCapabilities();

  useEffect(() => {
    setBrokenSrcs({});
  }, [attachments]);

  const imageAttachments = attachments.filter(item => item.kind !== 'file' && item.kind !== 'video');
  const fileAttachments = attachments.filter(item => item.kind === 'file');

  const markSrcBroken = (src: string) => {
    setBrokenSrcs(prev => (prev[src] ? prev : { ...prev, [src]: true }));
  };

  const handleDrop = (event: React.DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    event.stopPropagation();
    setIsDragOver(false);
    if (isUploading) return;
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      void onUploadFiles(event.dataTransfer.files);
    }
  };

  const handleOpenFile = async (att: TodoAttachment) => {
    if (!onOpenOrDownloadFile || openingAttachmentId === att.id) return;
    setOpeningAttachmentId(att.id);
    try {
      await onOpenOrDownloadFile(att);
    } finally {
      setOpeningAttachmentId(prev => (prev === att.id ? null : prev));
    }
  };

  return (
    <section
      onMouseDown={() => onActivateTarget?.()}
      className={
        compact
          ? 'rounded-lg border border-slate-200 bg-white p-3'
          : 'rounded-xl border border-slate-200 bg-white p-4 shadow-xs'
      }
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Paperclip size={compact ? 13 : 14} className="text-amber-500" />
          <span className={`${compact ? 'text-[11px]' : 'text-[12px]'} font-bold text-slate-800`}>
            {title || (compact ? '子任务多媒体与文档' : '附件专区（图片 / 文档）')}
          </span>
        </div>
        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-0.5 text-[11px]">
          <button
            type="button"
            onClick={() => setActiveTab('image')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors ${
              activeTab === 'image'
                ? 'bg-white text-sky-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <ImageIcon size={12} />
            图片 ({imageAttachments.length})
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('file')}
            className={`inline-flex items-center gap-1 rounded-md px-2.5 py-1 font-semibold transition-colors ${
              activeTab === 'file'
                ? 'bg-white text-indigo-700 shadow-xs'
                : 'text-slate-500 hover:text-slate-800'
            }`}
          >
            <FileText size={12} />
            文件 ({fileAttachments.length})
          </button>
        </div>
      </div>

      {activeTab === 'image' ? (
        <div className="mt-3 space-y-3">
          {/* Layer 1: Upload / Capture Dropzone */}
          <div
            onDragOver={event => {
              event.preventDefault();
              if (!isDragOver) setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`space-y-2.5 rounded-xl border border-dashed px-3.5 py-3 transition-colors ${
              isDragOver
                ? 'border-sky-400 bg-sky-50'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-sky-200 bg-sky-50 text-sky-600">
                {isUploading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <UploadCloud size={15} />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-800">
                  图片上传与采集区（原图无损保留）
                </div>
                <div className="text-[10px] text-slate-500">
                  支持拖拽图片到此区域，或在任务描述框直接 Ctrl+V 粘贴；也可点击下方采集，自动校正手机竖拍方向
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {!capabilities.canUseNativeFileDialog && (
                <>
                  <input
                    ref={mobileCameraInputRef}
                    type="file"
                    accept="image/*"
                    capture="environment"
                    className="hidden"
                    onChange={event => {
                      if (event.target.files && event.target.files.length > 0) {
                        void onUploadFiles(event.target.files);
                        event.target.value = '';
                      }
                    }}
                  />
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp,image/gif,image/bmp"
                    multiple
                    className="hidden"
                    onChange={event => {
                      if (event.target.files && event.target.files.length > 0) {
                        void onUploadFiles(event.target.files);
                        event.target.value = '';
                      }
                    }}
                  />
                  <button
                    type="button"
                    disabled={isUploading}
                    onClick={() => mobileCameraInputRef.current?.click()}
                    className="inline-flex items-center gap-1 rounded-lg border border-sky-200 bg-sky-50 px-2.5 py-1.5 text-[11px] font-semibold text-sky-700 hover:bg-sky-100 disabled:opacity-50"
                    title="调起手机系统原生相机拍照"
                  >
                    <Smartphone size={12} className="text-sky-600" />
                    手机直拍
                  </button>
                </>
              )}
              {capabilities.platformLayout !== 'mobile' && (
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={onOpenCamera}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  title="调用摄像头拍照"
                >
                  <Camera size={12} className="text-sky-600" />
                  拍照
                </button>
              )}
              {capabilities.canScreenSnip && (
                <button
                  type="button"
                  disabled={isUploading}
                  onClick={onStartSnip}
                  className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                  title="框选屏幕截图加入卡片"
                >
                  <Scissors size={12} className="text-emerald-600" />
                  截屏
                </button>
              )}
              <button
                type="button"
                disabled={isUploading}
                onClick={() => {
                  if (capabilities.canUseNativeFileDialog) {
                    onPickImage();
                  } else {
                    fileInputRef.current?.click();
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50"
                title="选择图片加入卡片"
              >
                <ImagePlus size={12} className="text-amber-600" />
                {capabilities.canUseNativeFileDialog ? '本地选图' : '相册选图'}
              </button>
            </div>
          </div>

          {/* Layer 2: Responsive 4:3 Preview Gallery */}
          {imageAttachments.length > 0 && (
            <div>
              <div className="mb-2 flex items-center justify-between text-[10px] text-slate-500">
                <span className="font-semibold uppercase tracking-wider">
                  预览画廊（点击查看完整原图）
                </span>
                <span>卡片仅截取前 2 张展示</span>
              </div>
              <div
                className={
                  compact
                    ? 'grid grid-cols-3 gap-2 sm:grid-cols-4'
                    : 'grid grid-cols-2 gap-2.5 sm:grid-cols-3'
                }
              >
                {imageAttachments.map((att, index) => {
                  const isCover = coverAttachmentId === att.id;
                  const thumbSrc = att.thumbUrl || att.assetUrl;
                  const useContain = isAttachmentContainMode(att);

                  return (
                    <div
                      key={att.id}
                      className={`group overflow-hidden rounded-xl border bg-slate-100 ${
                        isCover
                          ? 'border-sky-400 ring-2 ring-sky-200'
                          : 'border-slate-200'
                      }`}
                    >
                      <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100">
                        <button
                          type="button"
                          onClick={() => {
                            if (thumbSrc && brokenSrcs[thumbSrc]) {
                              setBrokenSrcs(prev => {
                                const next = { ...prev };
                                delete next[thumbSrc];
                                return next;
                              });
                            }
                            setPreviewIndex(index);
                          }}
                          className="block h-full w-full text-left"
                          title={`查看完整原图：${att.originalName} (${att.width}×${att.height})`}
                        >
                          {thumbSrc && !brokenSrcs[thumbSrc] ? (
                            <img
                              src={thumbSrc}
                              alt={att.originalName}
                              loading="lazy"
                              onError={() => markSrcBroken(thumbSrc)}
                              style={attachmentImageStyle(att)}
                              className={`h-full w-full transition-transform duration-200 group-hover:scale-105 ${
                                useContain ? 'object-contain p-1' : 'object-cover'
                              }`}
                            />
                          ) : (
                            <div className="grid h-full w-full place-items-center text-[10px] text-slate-500">
                              {thumbSrc ? '图片加载失败' : '无预览'}
                            </div>
                          )}
                        </button>

                        <span className="pointer-events-none absolute left-1.5 top-1.5 rounded bg-slate-900/70 px-1.5 py-0.5 font-mono text-[9px] text-white backdrop-blur-sm">
                          {formatOrientationLabel(att)}
                        </span>
                        {att.syncState && att.syncState !== 'local' && (
                          <span
                            className={`pointer-events-none absolute right-1.5 top-1.5 rounded px-1.5 py-0.5 font-mono text-[9px] font-semibold backdrop-blur-sm ${
                              att.syncState === 'synced'
                                ? 'bg-emerald-600/90 text-white'
                                : 'bg-amber-500/90 text-white'
                            }`}
                          >
                            {att.syncState === 'synced' ? '已同步' : '待传'}
                          </span>
                        )}
                      </div>

                      <div className="flex items-center justify-between gap-1 border-t border-slate-200 bg-white px-1.5 py-1">
                        <button
                          type="button"
                          onClick={() => onSetCover(isCover ? null : att.id)}
                          className={`inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-semibold ${
                            isCover
                              ? 'bg-sky-600 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                          title={isCover ? '取消看板封面' : '设为看板封面'}
                        >
                          <Star size={9} fill={isCover ? 'currentColor' : 'none'} />
                          {isCover ? '封面' : '设封面'}
                        </button>

                        <div className="flex items-center gap-0.5">
                          <button
                            type="button"
                            onClick={() =>
                              onUpdateMeta(att.id, {
                                previewMode: useContain ? 'cover' : 'contain'
                              })
                            }
                            className={`rounded p-1 ${
                              useContain
                                ? 'bg-emerald-50 text-emerald-700'
                                : 'text-slate-500 hover:bg-slate-100 hover:text-slate-800'
                            }`}
                            title={
                              useContain
                                ? '当前：完整不裁切显示（点击切换填充取景）'
                                : '当前：焦点填充取景（点击切换完整不裁切）'
                            }
                          >
                            {useContain ? <Maximize2 size={10} /> : <Crop size={10} />}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`删除图片附件 "${att.originalName}"？`)) {
                                onDeleteAttachment(att.id);
                              }
                            }}
                            className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                            title="删除图片"
                          >
                            <Trash2 size={10} />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <div
            onDragOver={event => {
              event.preventDefault();
              if (!isDragOver) setIsDragOver(true);
            }}
            onDragLeave={() => setIsDragOver(false)}
            onDrop={handleDrop}
            className={`space-y-2.5 rounded-xl border border-dashed px-3.5 py-3 transition-colors ${
              isDragOver
                ? 'border-indigo-400 bg-indigo-50'
                : 'border-slate-300 bg-slate-50/70'
            }`}
          >
            <div className="flex items-center gap-2.5">
              <div className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-indigo-200 bg-indigo-50 text-indigo-600">
                {isUploading ? (
                  <Loader2 size={15} className="animate-spin" />
                ) : (
                  <FilePlus2 size={15} />
                )}
              </div>
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-slate-800">
                  办公文档与压缩包附件（原文件加密同步，上限 25 MB）
                </div>
                <div className="text-[10px] text-slate-500">
                  支持拖拽或批量选择 PDF、Word、Excel、PPT、TXT/MD/CSV/JSON/YAML 与 ZIP/7Z
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <input
                ref={documentInputRef}
                type="file"
                accept={TODO_DOCUMENT_FILE_ACCEPT}
                multiple
                className="hidden"
                onChange={event => {
                  if (event.target.files && event.target.files.length > 0) {
                    void onUploadFiles(event.target.files);
                    event.target.value = '';
                  }
                }}
              />
              <button
                type="button"
                disabled={isUploading}
                onClick={() => {
                  if (capabilities.canUseNativeFileDialog && onPickFile) {
                    onPickFile();
                  } else {
                    documentInputRef.current?.click();
                  }
                }}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-200 bg-white px-2.5 py-1.5 text-[11px] font-semibold text-indigo-700 hover:bg-indigo-50 disabled:opacity-50"
                title="选择文档或压缩包加入任务"
              >
                <FilePlus2 size={12} className="text-indigo-600" />
                选择文档 / 压缩包
              </button>
            </div>
          </div>

          {fileAttachments.length > 0 ? (
            <div className="space-y-1.5">
              {fileAttachments.map(att => {
                const badge = getFileExtensionBadgeMeta(att.originalName || att.fileName || '');
                const isOpening = openingAttachmentId === att.id;
                const extension = extractFileExtension(att.originalName || att.fileName || '');
                const canPreview = extension === 'pdf' || extension === 'xls' || extension === 'xlsx';
                return (
                  <div
                    key={att.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 bg-white px-3 py-2 transition-colors hover:border-slate-300"
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span
                        className={`inline-flex shrink-0 items-center rounded border px-1.5 py-0.5 font-mono text-[9px] font-bold ${badge.badgeClass}`}
                      >
                        {badge.label}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[11px] font-semibold text-slate-800">
                          {att.originalName}
                        </div>
                        <div className="flex items-center gap-2 font-mono text-[9px] text-slate-400">
                          <span>{formatBytes(att.sizeBytes)}</span>
                          {att.syncState && att.syncState !== 'local' && (
                            <span
                              className={
                                att.syncState === 'synced'
                                  ? 'font-semibold text-emerald-600'
                                  : 'font-semibold text-amber-600'
                              }
                            >
                              {att.syncState === 'synced' ? '已同步' : '待传'}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      {canPreview && onPreviewFile && (
                        <button
                          type="button"
                          onClick={() => onPreviewFile(att)}
                          className="inline-flex items-center gap-1 rounded-lg border border-emerald-200 bg-emerald-50 px-2 py-1 text-[10px] font-semibold text-emerald-700 hover:bg-emerald-100"
                          title="在 TidyDesk 内只读预览"
                        >
                          预览
                        </button>
                      )}
                      {onOpenOrDownloadFile && (
                        <button
                          type="button"
                          disabled={isOpening}
                          onClick={() => void handleOpenFile(att)}
                          className="inline-flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-semibold text-slate-700 hover:border-sky-300 hover:bg-sky-50 hover:text-sky-700 disabled:opacity-50"
                          title={
                            capabilities.canUseNativeFileDialog
                              ? '按需拉取并用系统默认程序打开'
                              : '下载该文件附件'
                          }
                        >
                          {isOpening ? (
                            <Loader2 size={10} className="animate-spin" />
                          ) : capabilities.canUseNativeFileDialog ? (
                            <ExternalLink size={10} />
                          ) : (
                            <Download size={10} />
                          )}
                          <span>{capabilities.canUseNativeFileDialog ? '打开' : '下载'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          if (confirm(`删除文件附件 "${att.originalName}"？`)) {
                            onDeleteAttachment(att.id);
                          }
                        }}
                        className="rounded p-1 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                        title="删除文件附件"
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="rounded-xl border border-dashed border-slate-200 bg-slate-50 px-4 py-4 text-center text-[11px] text-slate-400">
              暂未添加文档附件，点击上方按钮或直接拖拽文件至此即可上传同步
            </div>
          )}
        </div>
      )}

      {previewIndex !== null && (
        <TodoLightboxModal
          attachments={imageAttachments}
          activeIndex={previewIndex}
          coverAttachmentId={coverAttachmentId}
          onIndexChange={setPreviewIndex}
          onSetCover={onSetCover}
          onUpdateMeta={onUpdateMeta}
          onClose={() => setPreviewIndex(null)}
        />
      )}
    </section>
  );
};
