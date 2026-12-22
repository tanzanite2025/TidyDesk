import React, { useEffect, useMemo, useState } from 'react';
import { Loader2, X } from 'lucide-react';
import type { TodoAttachment } from '../../types/todo';

interface TodoDocumentPreviewModalProps {
  attachment: TodoAttachment;
  onClose: () => void;
}

type PreviewKind = 'pdf' | 'excel' | 'unsupported';
type SpreadsheetModule = typeof import('xlsx');

function resolveDocumentPreviewKind(fileName: string): PreviewKind {
  const extension = fileName.trim().toLowerCase().split('.').pop() || '';
  if (extension === 'pdf') return 'pdf';
  if (extension === 'xls' || extension === 'xlsx') return 'excel';
  return 'unsupported';
}

function isSpreadsheetCellValue(value: unknown): value is string | number | boolean | Date {
  return (
    typeof value === 'string' ||
    typeof value === 'number' ||
    typeof value === 'boolean' ||
    value instanceof Date
  );
}

export const TodoDocumentPreviewModal: React.FC<TodoDocumentPreviewModalProps> = ({
  attachment,
  onClose
}) => {
  const previewKind = useMemo(
    () => resolveDocumentPreviewKind(attachment.originalName || attachment.fileName || ''),
    [attachment.fileName, attachment.originalName]
  );
  const [spreadsheetModule, setSpreadsheetModule] = useState<SpreadsheetModule | null>(null);
  const [workbook, setWorkbook] = useState<import('xlsx').WorkBook | null>(null);
  const [activeSheetName, setActiveSheetName] = useState('');
  const [isLoading, setIsLoading] = useState(previewKind === 'excel');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (previewKind !== 'excel') {
      setSpreadsheetModule(null);
      setWorkbook(null);
      setIsLoading(false);
      return undefined;
    }
    if (!attachment.assetUrl) {
      setErrorMessage('附件没有可读取的本地路径');
      setIsLoading(false);
      return undefined;
    }

    const controller = new AbortController();
    let isActive = true;
    setIsLoading(true);
    setErrorMessage(null);
    setSpreadsheetModule(null);
    setWorkbook(null);
    void fetch(attachment.assetUrl, { signal: controller.signal })
      .then(response => {
        if (!response.ok) throw new Error(`读取附件失败（${response.status}）`);
        return response.arrayBuffer();
      })
      .then(async bytes => {
        const loadedSpreadsheetModule = await import('xlsx');
        if (!isActive || controller.signal.aborted) return;
        const parsed = loadedSpreadsheetModule.read(bytes, {
          type: 'array',
          cellDates: true,
          sheetRows: 500
        });
        setSpreadsheetModule(loadedSpreadsheetModule);
        setWorkbook(parsed);
        setActiveSheetName(parsed.SheetNames[0] || '');
      })
      .catch(error => {
        if (error instanceof DOMException && error.name === 'AbortError') return;
        setErrorMessage(error instanceof Error ? error.message : 'Excel 文件解析失败');
      })
      .finally(() => {
        if (isActive) setIsLoading(false);
      });
    return () => {
      isActive = false;
      controller.abort();
    };
  }, [attachment.assetUrl, previewKind]);

  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [onClose]);

  const activeSheet = workbook?.Sheets[activeSheetName];
  const rows = activeSheet && spreadsheetModule
    ? (spreadsheetModule.utils.sheet_to_json(activeSheet, {
        header: 1,
        raw: false,
        defval: '',
        range: 'A1:CB500'
      }) as unknown[][])
    : [];
  const limitedRows = rows.map(row =>
    row.slice(0, 80).map(cell => (isSpreadsheetCellValue(cell) ? String(cell) : ''))
  );
  const maxColumnCount = limitedRows.reduce((max, row) => Math.max(max, row.length), 0);

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-slate-950/65 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="flex h-[92vh] w-[96vw] max-w-[1500px] flex-col overflow-hidden rounded-2xl border border-slate-300 bg-white shadow-2xl"
        onClick={event => event.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-3 border-b border-slate-200 bg-slate-50 px-4 py-3">
          <div className="min-w-0">
            <div className="truncate text-[13px] font-bold text-slate-900">
              {attachment.originalName}
            </div>
            <div className="mt-0.5 text-[10px] text-slate-500">
              {previewKind === 'pdf'
                ? 'PDF 只读预览'
                : previewKind === 'excel'
                  ? 'Excel 只读预览 · 每张表最多 500 行、80 列'
                  : '暂不支持预览'}
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-200 hover:text-slate-900"
            title="关闭预览"
          >
            <X size={17} />
          </button>
        </div>

        {previewKind === 'pdf' && attachment.assetUrl ? (
          <iframe
            title={`预览 ${attachment.originalName}`}
            src={attachment.assetUrl}
            className="min-h-0 flex-1 border-0 bg-slate-100"
          />
        ) : previewKind === 'excel' ? (
          <div className="flex min-h-0 flex-1 flex-col">
            {workbook && workbook.SheetNames.length > 0 && (
              <div className="flex shrink-0 gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3 py-2">
                {workbook.SheetNames.map(sheetName => (
                  <button
                    key={sheetName}
                    type="button"
                    onClick={() => setActiveSheetName(sheetName)}
                    className={`shrink-0 rounded-md px-2.5 py-1 text-[11px] font-semibold ${
                      sheetName === activeSheetName
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 hover:bg-slate-100'
                    }`}
                  >
                    {sheetName}
                  </button>
                ))}
              </div>
            )}
            <div className="min-h-0 flex-1 overflow-auto bg-slate-100 p-3">
              {isLoading ? (
                <div className="flex h-full items-center justify-center gap-2 text-[12px] text-slate-500">
                  <Loader2 size={15} className="animate-spin" /> 正在读取工作簿
                </div>
              ) : errorMessage ? (
                <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 text-[12px] text-rose-700">
                  {errorMessage}
                </div>
              ) : limitedRows.length === 0 ? (
                <div className="rounded-lg border border-slate-200 bg-white p-4 text-[12px] text-slate-500">
                  当前工作表没有可显示的数据。
                </div>
              ) : (
                <table className="min-w-full border-collapse bg-white text-[11px]">
                  <tbody>
                    {limitedRows.map((row, rowIndex) => (
                      <tr key={`row-${rowIndex}`}>
                        {Array.from({ length: maxColumnCount }, (_, columnIndex) => (
                          <td
                            key={`cell-${rowIndex}-${columnIndex}`}
                            className="max-w-[320px] whitespace-pre-wrap border border-slate-200 px-2 py-1 align-top text-slate-700"
                          >
                            {row[columnIndex] || ''}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
            {limitedRows.length > 0 && (
              <div className="shrink-0 border-t border-slate-200 bg-white px-3 py-2 text-[10px] text-slate-500">
                预览最多显示 500 行、80 列，文件内容保持只读。
              </div>
            )}
          </div>
        ) : (
          <div className="flex flex-1 items-center justify-center p-6 text-[12px] text-slate-500">
            当前文件类型没有内置预览，请使用“打开”调用系统默认程序。
          </div>
        )}
      </div>
    </div>
  );
};
