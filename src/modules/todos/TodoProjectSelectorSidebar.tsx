import React, { useState } from 'react';
import { Check, FolderKanban, Pencil, Plus, X } from 'lucide-react';
import type {
  TodoProjectGroup,
  TodoProjectSelection
} from './todoProjectGroupStorage';
import { DEFAULT_UNASSIGNED_TASK_GROUP_NAME, TODO_UNGROUPED_PROJECT_SELECTION } from './todoProjectGroupStorage';

interface TodoProjectSelectorSidebarProps {
  projects: TodoProjectGroup[];
  selectedProjectSelection: TodoProjectSelection;
  projectCardCounts: Record<string, number>;
  canNameDefaultProject: boolean;
  onSelectProject: (projectSelection: TodoProjectSelection) => void;
  onCreateProject: (projectName: string) => void;
  onRenameProject: (projectId: string, projectName: string) => Promise<boolean>;
}

export const TodoProjectSelectorSidebar: React.FC<TodoProjectSelectorSidebarProps> = ({
  projects,
  selectedProjectSelection,
  projectCardCounts,
  canNameDefaultProject,
  onSelectProject,
  onCreateProject,
  onRenameProject
}) => {
  const [isCreatingProject, setIsCreatingProject] = useState(false);
  const [newProjectName, setNewProjectName] = useState('');
  const [editingProjectId, setEditingProjectId] = useState<string | null>(null);
  const [editingProjectName, setEditingProjectName] = useState('');
  const [isSavingProjectName, setIsSavingProjectName] = useState(false);

  const submitNewProject = () => {
    const projectName = newProjectName.trim();
    if (!projectName) return;
    onCreateProject(projectName);
    setNewProjectName('');
    setIsCreatingProject(false);
  };

  const cancelNewProject = () => {
    setNewProjectName('');
    setIsCreatingProject(false);
  };

  const beginRenameProject = (projectId: string, projectName: string) => {
    setEditingProjectId(projectId);
    setEditingProjectName(projectName);
  };

  const cancelRenameProject = () => {
    setEditingProjectId(null);
    setEditingProjectName('');
  };

  const submitProjectRename = async (projectId: string) => {
    const projectName = editingProjectName.trim();
    if (!projectName || isSavingProjectName) return;

    setIsSavingProjectName(true);
    try {
      const saved = await onRenameProject(projectId, projectName);
      if (saved) cancelRenameProject();
    } finally {
      setIsSavingProjectName(false);
    }
  };

  const projectRows = [
    ...(projectCardCounts[TODO_UNGROUPED_PROJECT_SELECTION] > 0
      ? [{
          id: TODO_UNGROUPED_PROJECT_SELECTION,
          name: DEFAULT_UNASSIGNED_TASK_GROUP_NAME,
          count: projectCardCounts[TODO_UNGROUPED_PROJECT_SELECTION]
        }]
      : []),
    ...projects.map(project => ({
      id: project.id,
      name: project.name,
      count: projectCardCounts[project.id] || 0
    }))
  ];

  return (
    <aside className="flex min-h-[520px] min-w-0 flex-col rounded-xl border border-slate-200 bg-white/90 p-2.5 shadow-sm">
      <div className="flex items-center justify-between px-2 py-1.5">
        <div className="flex items-center gap-1.5 text-[12px] font-bold text-slate-800">
          <FolderKanban size={14} className="text-sky-600" />
          <span>项目</span>
        </div>
        <button
          type="button"
          onClick={() => {
            if (isCreatingProject) {
              cancelNewProject();
            } else {
              setIsCreatingProject(true);
            }
          }}
          className="rounded-md p-1 text-slate-400 hover:bg-sky-50 hover:text-sky-600"
          title={isCreatingProject ? '取消新建项目' : '新建项目'}
          aria-label={isCreatingProject ? '取消新建项目' : '新建项目'}
        >
          {isCreatingProject ? <X size={14} /> : <Plus size={14} />}
        </button>
      </div>

      {isCreatingProject && (
        <div className="mb-2 rounded-lg border border-sky-200 bg-sky-50/70 p-2">
          <input
            autoFocus
            value={newProjectName}
            onChange={event => setNewProjectName(event.target.value)}
            onKeyDown={event => {
              if (event.key === 'Enter') {
                event.preventDefault();
                submitNewProject();
              }
              if (event.key === 'Escape') {
                cancelNewProject();
              }
            }}
            placeholder="项目名称"
            className="h-8 w-full rounded-md border border-sky-200 bg-white px-2 text-[11px] text-slate-800 outline-none placeholder:text-slate-400 focus:border-sky-400"
          />
          <div className="mt-1.5 grid grid-cols-[minmax(0,1fr)_auto] gap-1.5">
            <button
              type="button"
              onClick={submitNewProject}
              disabled={!newProjectName.trim()}
              className="rounded-md bg-sky-600 px-2 py-1.5 text-[10px] font-semibold text-white hover:bg-sky-700 disabled:cursor-not-allowed disabled:opacity-40"
            >
              添加项目
            </button>
            <button
              type="button"
              onClick={cancelNewProject}
              className="rounded-md border border-slate-200 bg-white px-2 py-1.5 text-[10px] font-semibold text-slate-600 hover:bg-slate-100"
            >
              取消
            </button>
          </div>
        </div>
      )}

      <div className="space-y-1 overflow-y-auto">
        {projectRows.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-200 px-2.5 py-3 text-center text-[10px] text-slate-400">
            暂无项目，点击右上角新建
          </div>
        )}
        {projectRows.map(project => {
          const isActive = selectedProjectSelection === project.id;
          const isEditing = editingProjectId === project.id;
          return (
            <div key={project.id} className="flex items-center gap-1">
              {isEditing ? (
                <form
                  className="flex min-w-0 flex-1 items-center gap-1"
                  onSubmit={event => {
                    event.preventDefault();
                    void submitProjectRename(project.id);
                  }}
                >
                  <input
                    autoFocus
                    maxLength={80}
                    value={editingProjectName}
                    onChange={event => setEditingProjectName(event.target.value)}
                    onFocus={event => event.currentTarget.select()}
                    onKeyDown={event => {
                      if (event.key === 'Escape' && !isSavingProjectName) {
                        event.preventDefault();
                        cancelRenameProject();
                      }
                    }}
                    aria-label="项目名称"
                    disabled={isSavingProjectName}
                    className="h-8 min-w-0 flex-1 rounded-md border border-sky-300 bg-white px-2 text-[11px] text-slate-800 outline-none focus:border-sky-500"
                  />
                  <button
                    type="submit"
                    disabled={!editingProjectName.trim() || isSavingProjectName}
                    className="rounded-md p-1 text-sky-600 hover:bg-sky-50 disabled:opacity-40"
                    title="保存项目名称"
                    aria-label="保存项目名称"
                  >
                    <Check size={13} />
                  </button>
                  <button
                    type="button"
                    disabled={isSavingProjectName}
                    onClick={cancelRenameProject}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-40"
                    title="取消重命名"
                    aria-label="取消重命名"
                  >
                    <X size={13} />
                  </button>
                </form>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onSelectProject(project.id)}
                    className={`flex min-w-0 flex-1 items-center gap-2 rounded-lg px-2.5 py-2 text-left transition-colors ${
                      isActive
                        ? 'bg-sky-50 text-sky-700 ring-1 ring-sky-200'
                        : 'text-slate-600 hover:bg-slate-50 hover:text-slate-900'
                    }`}
                  >
                    <span className="min-w-0 flex-1 truncate text-[11px] font-semibold">{project.name}</span>
                    <span
                      className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] ${
                        isActive ? 'bg-white text-sky-700' : 'bg-slate-100 text-slate-500'
                      }`}
                    >
                      {project.count}
                    </span>
                    {isActive && <Check size={12} className="shrink-0" />}
                  </button>
                  {(project.id !== TODO_UNGROUPED_PROJECT_SELECTION || canNameDefaultProject) && <button
                    type="button"
                    onClick={() => beginRenameProject(project.id, project.name)}
                    className="rounded-md p-1 text-slate-300 hover:bg-sky-50 hover:text-sky-600"
                    title={`重命名${project.id === TODO_UNGROUPED_PROJECT_SELECTION ? '任务分组' : '项目'} ${project.name}`}
                    aria-label={`重命名${project.id === TODO_UNGROUPED_PROJECT_SELECTION ? '任务分组' : '项目'} ${project.name}`}
                  >
                    <Pencil size={12} />
                  </button>}
                </>
              )}
            </div>
          );
        })}
      </div>

      <div className="mt-auto rounded-lg bg-slate-50 px-2.5 py-2 text-[10px] leading-4 text-slate-400">
        选择项目后，右侧按待处理、进行中和已完成显示该项目的任务。
      </div>
    </aside>
  );
};
