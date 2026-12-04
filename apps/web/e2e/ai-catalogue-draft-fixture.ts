import type { Page } from '@playwright/test';
import { crmShell } from './crm-shell-fixture';
import { aiAgent, aiDetail, aiModel, aiOptions } from '../src/test/ai-catalogue-fixtures';
import {
  knowledgeBase,
  knowledgeDetail,
  knowledgeGroup,
} from '../src/test/knowledge-policy-fixtures';

const modelList = '/admin/ai-models';
const agentList = '/admin/agents';
const knowledgeList = '/admin/knowledge-bases';
const groupList = knowledgeList + '?kind=kb-groups';
const model = modelList + '/' + aiModel.id;
const agent = agentList + '/' + aiAgent.id;
const knowledge = knowledgeList + '/' + knowledgeBase.id;
const group = knowledgeList + '/groups/' + knowledgeGroup.id;

export const aiCatalogueDraftRoutes = [
  {
    id: 'model-new',
    path: modelList + '/new',
    list: modelList,
    cancel: modelList,
    field: '#ai-model-title',
    title: aiModel.title,
  },
  {
    id: 'model-edit',
    path: model + '/edit',
    list: modelList,
    cancel: model,
    field: '#ai-model-title',
    title: aiModel.title,
  },
  {
    id: 'model-budget',
    path: model + '/budget',
    list: modelList,
    cancel: model,
    field: '#ai-model-monthlyTokenLimit',
    title: aiModel.title,
  },
  {
    id: 'agent-new',
    path: agentList + '/new',
    list: agentList,
    cancel: agentList,
    field: '#agent-title',
    title: aiAgent.title,
  },
  {
    id: 'agent-edit',
    path: agent + '/edit',
    list: agentList,
    cancel: agent,
    field: '#agent-title',
    title: aiAgent.title,
  },
  {
    id: 'knowledge-new',
    path: knowledgeList + '/new',
    list: knowledgeList,
    cancel: knowledgeList,
    field: '#kb-title',
    title: knowledgeBase.title,
  },
  {
    id: 'knowledge-edit',
    path: knowledge + '/edit',
    list: knowledgeList,
    cancel: knowledge,
    field: '#kb-title',
    title: knowledgeBase.title,
  },
  {
    id: 'group-new',
    path: knowledgeList + '/groups/new',
    list: groupList,
    cancel: groupList,
    field: '#kb-title',
    title: knowledgeGroup.title,
  },
  {
    id: 'group-edit',
    path: group + '/edit',
    list: groupList,
    cancel: group,
    field: '#kb-title',
    title: knowledgeGroup.title,
  },
] as const;

export async function setupAiCatalogueDraft(page: Page, locale: 'en' | 'fa') {
  await crmShell(page, locale);
  const endpoints = {
    [modelList]: [aiModel],
    [model]: aiModel,
    [agentList]: [aiAgent],
    [agentList + '/options']: aiOptions,
    [agent]: aiDetail,
    [knowledgeList]: [knowledgeBase],
    [knowledge]: knowledgeDetail,
    '/admin/kb-groups': [knowledgeGroup],
    ['/admin/kb-groups/' + knowledgeGroup.id]: { ...knowledgeGroup, members: [] },
  };
  for (const [path, json] of Object.entries(endpoints))
    await page.route(
      (url) => url.pathname === '/api' + path,
      (route) => route.fulfill({ json })
    );
}
