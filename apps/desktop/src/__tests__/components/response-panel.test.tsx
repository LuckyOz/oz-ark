import { afterEach, beforeEach, describe, it, expect, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { HttpError, Tab } from "@apiark/types";

let mockActiveTab: Tab | null = null;

vi.mock("react-i18next", () => ({
  useTranslation: () => ({
    t: (key: string) =>
      (
        ({
          "response.body": "Body",
          "response.headers": "Headers",
          "response.cookies": "Cookies",
          "response.tests": "Tests",
          "response.timing": "Timing",
          "response.console": "Console",
          "response.code": "Code",
          "response.noResponse": "Send a request to see the response",
        }) as Record<string, string>
      )[key] ?? key,
  }),
}));

vi.mock("@/stores/tab-store", () => ({
  useActiveTab: () => mockActiveTab,
  useTabStore: {
    getState: () => ({
      loadSavedResponse: vi.fn(),
      updateResponse: vi.fn(),
    }),
  },
}));

vi.mock("@/stores/diff-store", () => ({
  useDiffStore: () => ({
    saveSnapshot: vi.fn(),
    open: vi.fn(),
  }),
}));

vi.mock("@/lib/tauri-api", () => ({
  readFullResponse: vi.fn(),
  saveResponseFile: vi.fn(),
}));

vi.mock("@/components/ui/code-editor", () => ({
  CodeEditor: () => <div data-testid="mock-code-editor" />,
}));

vi.mock("@/components/response/code-generation-panel", () => ({
  CodeGenerationPanel: () => <div data-testid="mock-code-generation-panel">Code Panel</div>,
}));

vi.mock("@/components/response/test-results-panel", () => ({
  TestResultsPanel: () => <div data-testid="mock-test-results-panel">Tests Panel</div>,
}));

vi.mock("@/components/response/saved-responses-panel", () => ({
  SavedResponsesPanel: () => <div data-testid="mock-saved-responses-panel">Saved Panel</div>,
}));

vi.mock("@/components/response/timing-panel", () => ({
  TimingPanel: () => <div data-testid="mock-timing-panel">Timing Panel</div>,
}));

import { ResponseBodyPanel, ResponsePanel } from "@/components/response/response-panel";

function makeErrorTab(error: HttpError | null): Tab {
  return {
    id: "tab_1",
    name: "Create Salesman",
    filePath: null,
    collectionPath: null,
    isDirty: false,
    isPreview: false,
    protocol: "http",
    method: "POST",
    url: "http://localhost:5007/api/V1/Salesman/Create",
    params: [],
    headers: [],
    body: { type: "json", content: "{}", formData: [] },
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
    error,
    testResults: [],
    assertionResults: [],
    consoleOutput: [],
    conflictState: null,
  };
}

const sampleError: HttpError = {
  errorType: "connectionRefused",
  message: "Connection refused: error sending request for url (http://localhost:5007/api/V1/Salesman/Create)",
  suggestion: "Is the server running? Check the host and port.",
};

describe("ResponsePanel and ResponseBodyPanel error state", () => {
  beforeEach(() => {
    mockActiveTab = makeErrorTab(sampleError);
  });

  afterEach(() => {
    cleanup();
  });

  it("shows error in ResponseBodyPanel during split-body mode", () => {
    render(<ResponseBodyPanel />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(sampleError.message);
    expect(alert).toHaveTextContent(sampleError.suggestion!);
  });

  it("does not duplicate error in ResponsePanel when excludeBody=true and allows switching all tabs", () => {
    render(<ResponsePanel excludeBody />);

    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("mock-code-generation-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Headers" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Send a request to see the response")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Cookies" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Send a request to see the response")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tests" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("mock-test-results-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Timing" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Send a request to see the response")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Console" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/No console output/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Saved" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("mock-saved-responses-panel")).toBeInTheDocument();
  });

  it("shows error on Body tab when excludeBody=false and still allows switching to other tabs", () => {
    render(<ResponsePanel />);

    const alert = screen.getByRole("alert");
    expect(alert).toHaveTextContent(sampleError.message);
    expect(alert).toHaveTextContent(sampleError.suggestion!);

    fireEvent.click(screen.getByRole("button", { name: "Code" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("mock-code-generation-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Console" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText(/No console output/)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Tests" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("mock-test-results-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Saved" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByTestId("mock-saved-responses-panel")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Headers" }));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("Send a request to see the response")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Body" }));
    expect(screen.getByRole("alert")).toHaveTextContent(sampleError.message);
  });
});
