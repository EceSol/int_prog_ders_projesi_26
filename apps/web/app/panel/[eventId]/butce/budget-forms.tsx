'use client';

import { BUDGET_KINDS, budgetCategorySchema, budgetItemSchema } from '@gamejam/shared';
import { Field, Select, TextArea } from '@/components/ui';
import { kurusToInput } from '@/lib/money';
import { type BudgetRow, budgetKindLabels, type NamedOption, selectOptions } from '@/lib/resources';
import { ResourceForm } from '../resource-form';

export function CategoryForm({
  base,
  category,
  used,
}: {
  base: string;
  category?: NamedOption;
  used?: boolean;
}) {
  return (
    <ResourceForm
      schema={budgetCategorySchema}
      path={base + '/categories' + (category ? '/' + category.id : '')}
      label={category ? 'Kategoriyi düzenle' : 'Kategori ekle'}
      edit={Boolean(category)}
      deleteLabel={category && !used ? 'Kategoriyi sil' : undefined}
    >
      {(fields) => (
        <Field name="name" label="Kategori adı" defaultValue={category?.name} error={fields.name} />
      )}
    </ResourceForm>
  );
}

export function BudgetItemForm({
  base,
  categories,
  item,
}: {
  base: string;
  categories: NamedOption[];
  item?: BudgetRow;
}) {
  return (
    <ResourceForm
      schema={budgetItemSchema}
      path={base + '/items' + (item ? '/' + item.id : '')}
      label={item ? 'Kalemi düzenle' : 'Bütçe kalemi ekle'}
      edit={Boolean(item)}
      deleteLabel={item ? 'Kalemi sil' : undefined}
    >
      {(fields) => (
        <>
          <Select
            name="kind"
            label="Tür"
            options={BUDGET_KINDS.map((value) => ({ value, label: budgetKindLabels[value] }))}
            defaultValue={item?.kind ?? 'expense'}
            error={fields.kind}
          />
          <Select
            name="categoryId"
            label="Kategori"
            options={selectOptions(categories)}
            placeholder="Kategori seç"
            defaultValue={item?.categoryId ?? ''}
            error={fields.categoryId}
          />
          <TextArea
            name="description"
            rows={3}
            label="Açıklama"
            defaultValue={item?.description}
            error={fields.description}
          />
          <Field
            name="plannedKurus"
            label="Planlanan tutar (TL)"
            inputMode="decimal"
            defaultValue={kurusToInput(item?.plannedKurus)}
            error={fields.plannedKurus}
          />
          <Field
            name="actualKurus"
            label="Gerçekleşen tutar (TL)"
            inputMode="decimal"
            defaultValue={kurusToInput(item?.actualKurus ?? 0)}
            error={fields.actualKurus}
          />
          <Field
            name="date"
            label="Tarih"
            type="date"
            defaultValue={item?.date ?? undefined}
            error={fields.date}
          />
        </>
      )}
    </ResourceForm>
  );
}
