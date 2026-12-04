import type { Page } from '@playwright/test';
import { crmShell } from './crm-shell-fixture';
import { aiAgent, aiDetail, aiModel, aiOptions } from '../src/test/ai-catalogue-fixtures';
import {
  knowledgeBase,
  knowledgeDetail,
  knowledgeGroup,
  policyEntry,
  policyGroup,
} from '../src/test/knowledge-policy-fixtures';
import {
  assignmentAgent,
  assignmentSlots,
  otherAssignmentAgent,
} from '../src/test/assignment-settings-fixtures';

const modelList = '/admin/ai-models';
const agentList = '/admin/agents';
const knowledgeList = '/admin/knowledge-bases';
const groupList = knowledgeList + '?kind=kb-groups';
const model = modelList + '/' + aiModel.id;
const agent = agentList + '/' + aiAgent.id;
const knowledge = knowledgeList + '/' + knowledgeBase.id;
const group = knowledgeList + '/groups/' + knowledgeGroup.id;
const policyList = '/admin/policies';
const policyGroupList = policyList + '?kind=policy-groups';
const policy = policyList + '/' + policyEntry.id;
const rulesGroup = policyList + '/groups/' + policyGroup.id;
const slotList = '/admin/agent-slots';
const slots = assignmentSlots();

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
  {
    id: 'policy-new',
    path: policyList + '/new',
    list: policyList,
    cancel: policyList,
    field: '#policy-title',
    title: policyEntry.title,
  },
  {
    id: 'policy-edit',
    path: policy + '/edit',
    list: policyList,
    cancel: policy,
    field: '#policy-title',
    title: policyEntry.title,
  },
  {
    id: 'policy-group-new',
    path: policyList + '/groups/new',
    list: policyGroupList,
    cancel: policyGroupList,
    field: '#policy-title',
    title: policyGroup.title,
  },
  {
    id: 'policy-group-edit',
    path: rulesGroup + '/edit',
    list: policyGroupList,
    cancel: rulesGroup,
    field: '#policy-title',
    title: policyGroup.title,
  },
] as const;

export const slotDraftRoutes = slots.map(({ slotKey }) => ({
  id: slotKey,
  path: `${slotList}/${slotKey}/edit`,
  list: slotList,
  cancel: `${slotList}/${slotKey}`,
  field: `#slot-${slotKey}`,
}));

export async function setupAiCatalogueDraft(page: Page, locale: 'en' | 'fa', slotEditor = false) {
  await crmShell(page, locale);
  const endpoints = {
    [modelList]: [aiModel],
    [model]: aiModel,
    [agentList]: slotEditor ? [assignmentAgent, otherAssignmentAgent] : [aiAgent],
    [agentList + '/options']: aiOptions,
    [agent]: aiDetail,
    [knowledgeList]: [knowledgeBase],
    [knowledge]: knowledgeDetail,
    '/admin/kb-groups': [knowledgeGroup],
    ['/admin/kb-groups/' + knowledgeGroup.id]: { ...knowledgeGroup, members: [] },
    [policyList]: [policyEntry],
    [policy]: policyEntry,
    '/admin/policy-groups': [policyGroup],
    ['/admin/policy-groups/' + policyGroup.id]: { ...policyGroup, members: [policyEntry] },
    [slotList]: slots,
  };
  for (const [path, json] of Object.entries(endpoints))
    await page.route(
      (url) => url.pathname === '/api' + path,
      (route) => route.fulfill({ json })
    );
}
