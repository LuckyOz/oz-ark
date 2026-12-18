import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { RequestBody, Tab } from "@apiark/types";

const mockSetBody = vi.fn();
let mockActiveTab: Tab | null = null;

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      (
        ({
          "request.params": "Params",
          "request.headers": "Headers",
          "request.body": "Body",
          "request.auth": "Auth",
          "request.scripts": "Scripts",
          "request.tests": "Tests",
          "request.preRequest": "Pre-Request",
          "request.postResponse": "Post-Response",
          "request.assertions": "Assertions",
          "request.testScript": "Test Script",
          "request.value": "Value",
          "request.field": "Field",
          "body.none": "None",
          "body.json": "JSON",
          "body.xml": "XML",
          "body.raw": "Raw",
          "body.urlencoded": "URL Encoded",
          "body.formData": "Form Data",
        }) as Record<string, string>
      )[key] ?? key,
  }),
}));

vi.mock("@/stores/tab-store", () => ({
  useActiveTab: () => mockActiveTab,
  useTabStore: () => ({
    setParams: vi.fn(),
    setHeaders: vi.fn(),
    setBody: mockSetBody,
    setAuth: vi.fn(),
    setUrl: vi.fn(),
    setPathVariables: vi.fn(),
    setPreRequestScript: vi.fn(),
    setPostResponseScript: vi.fn(),
    setTestScript: vi.fn(),
    setAssertions: vi.fn(),
  }),
}));

vi.mock("@/lib/tauri-api", () => ({
  oauthStartFlow: vi.fn(),
  oauthGetTokenStatus: vi.fn(),
  oauthClearToken: vi.fn(),
}));

vi.mock("@/components/ui/code-editor", () => ({
  CodeEditor: ({
    height,
    language,
    value,
  }: {
    height?: string | number;
    language?: string;
    value: string;
  }) => (
    <div
      data-testid="mock-code-editor"
      data-height={String(height ?? "")}
      data-language={language ?? ""}
      data-value={value}
    />
  ),
}));

import { RequestPanel } from "@/components/request/request-panel";

function makeTab(body: RequestBody): Tab {
  return {
    id: "tab_1",
    name: "Create Salesman",
    filePath: null,
    collectionPath: null,
    isDirty: false,
    isPreview: false,
    protocol: "http",
    method: "POST",
    url: "{{baseUrl}}/api/V1/Salesman/Create",
    params: [],
    headers: [],
    body,
    auth: { type: "none" },
    pathVariables: {},
    preRequestScript: null,
    postResponseScript: null,
    testScript: null,
    assertions: null,
    graphql: null,
    grpc: null,
    response: null,
    savedResponses: [],
    activeSavedResponseId: null,
    loading: false,
    error: null,
    testResults: [],
    assertionResults: [],
    consoleOutput: [],
    conflictState: null,
  };
}

describe("RequestPanel BodyEditor layout", () => {
  beforeEach(() => {
    mockSetBody.mockReset();
    mockActiveTab = makeTab({
      type: "json",
      content: '{"batchId": "123"}',
      formData: [],
    });
  });

  afterEach(() => {
    cleanup();
  });

  it("fills available vertical space when Body tab is active with JSON content", () => {
    const { container } = render(<RequestPanel />);

    const root = container.firstElementChild as HTMLElement;
    const tabBar = root.children[0] as HTMLElement;
    const tabContent = root.children[1] as HTMLElement;

    expect(tabBar.className).toContain("shrink-0");
    expect(tabContent.className).toContain("overflow-auto");

    fireEvent.click(screen.getByRole("button", { name: "Body" }));

    expect(tabContent.className).toContain("flex");
    expect(tabContent.className).toContain("flex-col");
    expect(tabContent.className).toContain("min-h-0");
    expect(tabContent.className).toContain("flex-1");
    expect(tabContent.className).toContain("overflow-hidden");
    expect(tabContent.className).not.toContain("overflow-auto");

    const bodyEditorRoot = tabContent.firstElementChild as HTMLElement;
    expect(bodyEditorRoot.className).toContain("flex");
    expect(bodyEditorRoot.className).toContain("min-h-0");
    expect(bodyEditorRoot.className).toContain("flex-1");
    expect(bodyEditorRoot.className).toContain("flex-col");
    expect(bodyEditorRoot.className).toContain("overflow-hidden");

    const typeBar = bodyEditorRoot.children[0] as HTMLElement;
    expect(typeBar.className).toContain("shrink-0");
    expect(typeBar.className).toContain("flex-wrap");

    const editor = screen.getByTestId("mock-code-editor");
    expect(editor).toHaveAttribute("data-height", "100%");
    expect(editor).toHaveAttribute("data-language", "json");

    const editorWrapper = editor.parentElement as HTMLElement;
    expect(editorWrapper.className).toContain("min-h-0");
    expect(editorWrapper.className).toContain("flex-1");
    expect(editorWrapper.className).toContain("overflow-hidden");
  });

  it("passes height 100% with xml and plaintext languages for XML and Raw body types", () => {
    mockActiveTab = makeTab({
      type: "xml",
      content: "<root />",
      formData: [],
    });
    const { rerender } = render(<RequestPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Body" }));

    let editor = screen.getByTestId("mock-code-editor");
    expect(editor).toHaveAttribute("data-height", "100%");
    expect(editor).toHaveAttribute("data-language", "xml");

    mockActiveTab = makeTab({
      type: "raw",
      content: "plain body",
      formData: [],
    });
    rerender(<RequestPanel />);

    editor = screen.getByTestId("mock-code-editor");
    expect(editor).toHaveAttribute("data-height", "100%");
    expect(editor).toHaveAttribute("data-language", "plaintext");
  });

  it("wraps urlencoded and form-data editors in an internal flex-1 scroll container", () => {
    mockActiveTab = makeTab({
      type: "urlencoded",
      content: "",
      formData: [{ id: "kv_1", key: "a", value: "1", enabled: true }],
    });
    const { container, rerender } = render(<RequestPanel />);
    fireEvent.click(screen.getByRole("button", { name: "Body" }));

    const root = container.firstElementChild as HTMLElement;
    const tabContent = root.children[1] as HTMLElement;
    const bodyEditorRoot = tabContent.firstElementChild as HTMLElement;
    const urlencodedWrapper = bodyEditorRoot.children[1] as HTMLElement;

    expect(urlencodedWrapper.className).toContain("min-h-0");
    expect(urlencodedWrapper.className).toContain("flex-1");
    expect(urlencodedWrapper.className).toContain("overflow-auto");
    expect(screen.queryByTestId("mock-code-editor")).toBeNull();

    mockActiveTab = makeTab({
      type: "form-data",
      content: "",
      formData: [{ id: "kv_2", key: "file", value: "", enabled: true }],
    });
    rerender(<RequestPanel />);

    const formDataWrapper = bodyEditorRoot.children[1] as HTMLElement;
    expect(formDataWrapper.className).toContain("min-h-0");
    expect(formDataWrapper.className).toContain("flex-1");
    expect(formDataWrapper.className).toContain("overflow-auto");
    expect(screen.queryByTestId("mock-code-editor")).toBeNull();
  });

  it("fills available vertical space in Scripts tab and switches between Pre-Request and Post-Response", () => {
    mockActiveTab = {
      ...makeTab({ type: "none", content: "", formData: [] }),
      preRequestScript: "ark.env.set('a', '1');",
      postResponseScript: "console.log(ark.response.status);",
    };

    const { container } = render(<RequestPanel />);
    const root = container.firstElementChild as HTMLElement;
    const tabContent = root.children[1] as HTMLElement;

    fireEvent.click(screen.getByRole("button", { name: "Scripts" }));

    expect(tabContent.className).toContain("flex");
    expect(tabContent.className).toContain("flex-col");
    expect(tabContent.className).toContain("overflow-hidden");

    const scriptsRoot = tabContent.firstElementChild as HTMLElement;
    expect(scriptsRoot.className).toContain("flex");
    expect(scriptsRoot.className).toContain("min-h-0");
    expect(scriptsRoot.className).toContain("flex-1");
    expect(scriptsRoot.className).toContain("flex-col");
    expect(scriptsRoot.className).toContain("overflow-hidden");

    let editor = screen.getByTestId("mock-code-editor");
    expect(editor).toHaveAttribute("data-height", "100%");
    expect(editor).toHaveAttribute("data-language", "javascript");
    expect(editor).toHaveAttribute("data-value", "ark.env.set('a', '1');");
    expect(editor.parentElement?.className).toContain("min-h-0");
    expect(editor.parentElement?.className).toContain("flex-1");
    expect(editor.parentElement?.className).toContain("overflow-hidden");

    fireEvent.click(screen.getByRole("button", { name: "Post-Response" }));

    editor = screen.getByTestId("mock-code-editor");
    expect(editor).toHaveAttribute("data-height", "100%");
    expect(editor).toHaveAttribute("data-language", "javascript");
    expect(editor).toHaveAttribute("data-value", "console.log(ark.response.status);");
  });

  it("fills available vertical space in Tests tab and switches between Assertions and Test Script", () => {
    mockActiveTab = {
      ...makeTab({ type: "none", content: "", formData: [] }),
      assertions: "status: 200",
      testScript: "ark.test('ok', () => {});",
    };

    const { container } = render(<RequestPanel />);
    const root = container.firstElementChild as HTMLElement;
    const tabContent = root.children[1] as HTMLElement;

    fireEvent.click(screen.getByRole("button", { name: "Tests" }));

    expect(tabContent.className).toContain("flex");
    expect(tabContent.className).toContain("flex-col");
    expect(tabContent.className).toContain("overflow-hidden");

    const testsRoot = tabContent.firstElementChild as HTMLElement;
    expect(testsRoot.className).toContain("flex");
    expect(testsRoot.className).toContain("min-h-0");
    expect(testsRoot.className).toContain("flex-1");
    expect(testsRoot.className).toContain("flex-col");
    expect(testsRoot.className).toContain("overflow-hidden");

    let editor = screen.getByTestId("mock-code-editor");
    expect(editor).toHaveAttribute("data-height", "100%");
    expect(editor).toHaveAttribute("data-language", "yaml");
    expect(editor).toHaveAttribute("data-value", "status: 200");
    expect(editor.parentElement?.className).toContain("min-h-0");
    expect(editor.parentElement?.className).toContain("flex-1");
    expect(editor.parentElement?.className).toContain("overflow-hidden");

    fireEvent.click(screen.getByRole("button", { name: "Test Script" }));

    editor = screen.getByTestId("mock-code-editor");
    expect(editor).toHaveAttribute("data-height", "100%");
    expect(editor).toHaveAttribute("data-language", "javascript");
    expect(editor).toHaveAttribute("data-value", "ark.test('ok', () => {});");
  });
});
