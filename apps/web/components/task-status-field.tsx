import { TASK_STATUSES } from '@gamejam/shared';
import type { TaskStatus } from '@/lib/workspace';
import { Select } from './ui';

export const taskStatusLabels: Record<TaskStatus, string> = {
  todo: 'Yapılacak',
  doing: 'Yapılıyor',
  done: 'Bitti',
};
const options = TASK_STATUSES.map((value) => ({ value, label: taskStatusLabels[value] }));

export function TaskStatusField({ status = 'todo', error }: { status?: TaskStatus; error?: string }) {
  return <Select name="status" label="Durum" options={options} defaultValue={status} error={error} />;
}
