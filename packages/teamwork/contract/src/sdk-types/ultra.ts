/**
 * Ultra discussion-group surface: assistant directory, project assistants,
 * discussions, members, messages and the account-level event stream.
 */
import type { CastboardTransport } from './transport.js';
import type { CastboardResult } from './result.js';
import type {
  CastboardAssistant,
  CastboardAssistantQuery,
  CastboardAssistantReport,
  CastboardAssistantReportInput,
  CastboardDiscussion,
  CastboardDiscussionCreateInput,
  CastboardDiscussionEvent,
  CastboardDiscussionEventIncrement,
  CastboardDiscussionEventQuery,
  CastboardDiscussionMember,
  CastboardDiscussionMemberFailedInput,
  CastboardDiscussionMemberInput,
  CastboardDiscussionMemberQuery,
  CastboardDiscussionMemberReadyInput,
  CastboardDiscussionMemberUpdateInput,
  CastboardDiscussionMessageInput,
  CastboardDiscussionMessageQuery,
  CastboardDiscussionQuery,
  CastboardProjectAssistant,
  CastboardProjectAssistantAddInput,
  CastboardProjectAssistantQuery,
  CastboardProjectAssistantUpdateInput,
  CastboardTeamworkPage,
} from './types.js';

export declare class CastboardUltraAssistantApi {
  private readonly transport;
  constructor(transport: CastboardTransport);
  report(input: CastboardAssistantReportInput): Promise<CastboardResult<CastboardAssistantReport>>;
  list(query?: CastboardAssistantQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardAssistant>>>;
}

export declare class CastboardProjectAssistantApi {
  private readonly transport;
  constructor(transport: CastboardTransport);
  list(projectId: number | string, query?: CastboardProjectAssistantQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardProjectAssistant>>>;
  add(projectId: number | string, input: CastboardProjectAssistantAddInput): Promise<CastboardResult<CastboardProjectAssistant>>;
  update(projectId: number | string, assistantId: string, input: CastboardProjectAssistantUpdateInput): Promise<CastboardResult<CastboardProjectAssistant>>;
  remove(projectId: number | string, assistantId: string): Promise<CastboardResult<void>>;
}

export declare class CastboardUltraDiscussionApi {
  private readonly transport;
  constructor(transport: CastboardTransport);
  create(input: CastboardDiscussionCreateInput): Promise<CastboardResult<CastboardDiscussion>>;
  list(query?: CastboardDiscussionQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardDiscussion>>>;
  get(discussionId: string): Promise<CastboardResult<CastboardDiscussion>>;
  close(discussionId: string): Promise<CastboardResult<CastboardDiscussion>>;
}

export declare class CastboardUltraDiscussionMemberApi {
  private readonly transport;
  constructor(transport: CastboardTransport);
  list(discussionId: string, query?: CastboardDiscussionMemberQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardDiscussionMember>>>;
  add(discussionId: string, input: { members: CastboardDiscussionMemberInput[] }): Promise<CastboardResult<{ members: CastboardDiscussionMember[] }>>;
  update(discussionId: string, accountId: string, input: CastboardDiscussionMemberUpdateInput): Promise<CastboardResult<CastboardDiscussionMember>>;
  remove(discussionId: string, accountId: string): Promise<CastboardResult<void>>;
  ready(discussionId: string, accountId: string, input: CastboardDiscussionMemberReadyInput): Promise<CastboardResult<CastboardDiscussionMember>>;
  failed(discussionId: string, accountId: string, input: CastboardDiscussionMemberFailedInput): Promise<CastboardResult<CastboardDiscussionMember>>;
}

export declare class CastboardUltraMessageApi {
  private readonly transport;
  constructor(transport: CastboardTransport);
  send(discussionId: string, input: CastboardDiscussionMessageInput): Promise<CastboardResult<CastboardDiscussionEvent>>;
  list(discussionId: string, query?: CastboardDiscussionMessageQuery): Promise<CastboardResult<CastboardTeamworkPage<CastboardDiscussionEvent>>>;
}

export declare class CastboardUltraEventApi {
  private readonly transport;
  constructor(transport: CastboardTransport);
  list(query?: CastboardDiscussionEventQuery): Promise<CastboardResult<CastboardDiscussionEventIncrement>>;
  cursor(): Promise<CastboardResult<number>>;
}

export declare class CastboardUltraApi {
  readonly assistant: CastboardUltraAssistantApi;
  readonly projectAssistant: CastboardProjectAssistantApi;
  readonly discussion: CastboardUltraDiscussionApi;
  readonly discussionMember: CastboardUltraDiscussionMemberApi;
  readonly message: CastboardUltraMessageApi;
  readonly event: CastboardUltraEventApi;
  constructor(transport: CastboardTransport);
}
