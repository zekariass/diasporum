import React from "react";
import {
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react-native";
import { Alert, Linking } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import JobsScreen from "@/features/jobs/screens/jobs-screen";
import { NavigationDrawerProvider } from "@/core/navigation/drawer-context";
import { RightDrawerHost } from "@/core/navigation/right-drawer-shell";
import JobDetailScreen from "@/features/jobs/screens/job-detail-screen";
import JobEditorScreen from "@/features/jobs/screens/job-editor-screen";
import JobCollectionScreen from "@/features/jobs/screens/job-collection-screen";
import type {
  JobCategory,
  JobDetail,
  JobItem,
  JobRow,
} from "@/features/jobs/types/job-types";

const mockRouter = {
  push: jest.fn(),
  replace: jest.fn(),
  back: jest.fn(),
  canGoBack: jest.fn(() => false),
};
const mockClient = {
  get: jest.fn(),
  post: jest.fn(),
  put: jest.fn(),
  patch: jest.fn(),
  delete: jest.fn(),
};
let mockParams: Record<string, string> = {};

jest.mock("@/global.css", () => ({}));
jest.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));
jest.mock("expo-image-picker", () => ({
  requestMediaLibraryPermissionsAsync: async () => ({ granted: true }),
  launchImageLibraryAsync: async () => ({ canceled: true, assets: [] }),
}));
jest.mock("@react-native-community/datetimepicker", () => ({
  __esModule: true,
  default: () => null,
}));
jest.mock("expo-router", () => ({
  useRouter: () => mockRouter,
  get router() {
    return mockRouter;
  },
  useLocalSearchParams: () => mockParams,
  usePathname: () => "/jobs",
}));
jest.mock("@/core/session/session-provider", () => ({
  useSession: () => ({
    apiClient: mockClient,
    session: { activeCommunityId: "community-1", me: { id: "viewer-1" } },
  }),
}));

const CATEGORY: JobCategory = {
  id: "category-1",
  countryId: null,
  parentId: null,
  categoryKey: "technology",
  categoryType: "JOB",
  displayName: "Technology",
  description: null,
  sortOrder: 1,
};

function makeJob(overrides: Partial<JobRow> = {}): JobRow {
  return {
    id: "job-1",
    countryId: "country-1",
    communityId: "community-1",
    visibilityScope: "COMMUNITY",
    employerUserId: "owner-1",
    postedByUserId: "owner-1",
    businessAccountId: null,
    businessId: null,
    sourceType: "EMPLOYER_DIRECT",
    sourceName: null,
    sourceUrl: null,
    employerName: "Diasporum",
    title: "Backend engineer",
    description: "Build community services",
    employmentType: "PERMANENT",
    workHoursType: "FULL_TIME",
    workSchedule: "DAY",
    workplaceType: "HYBRID",
    workplaceAddressId: null,
    salaryMin: "3000",
    salaryMax: "4500",
    salaryCurrency: "EUR",
    applicationMethod: "INTERNAL",
    applicationUrl: null,
    applicationsEnabled: true,
    contactEnabled: true,
    closesAt: "2027-12-31T23:59:59Z",
    status: "PUBLISHED",
    verifiedEmployer: false,
    createdAt: "2026-10-01T00:00:00Z",
    updatedAt: "2026-10-01T00:00:00Z",
    publishedAt: "2026-10-01T00:00:00Z",
    deletedAt: null,
    ...overrides,
  };
}

function makeItem(
  overrides: Partial<Omit<JobItem, "job">> = {},
  job: Partial<JobRow> = {},
): JobItem {
  return {
    job: makeJob(job),
    categories: [CATEGORY],
    location: { city: "Frankfurt", region: "Hesse", formattedAddress: null },
    mediaIds: [],
    saved: false,
    canManage: false,
    myApplicationId: null,
    myApplicationStatus: null,
    ...overrides,
  };
}

function makeDetail(
  overrides: Partial<Omit<JobDetail, "job">> = {},
  job: Partial<JobRow> = {},
): JobDetail {
  return {
    ...makeItem(overrides, job),
    owner: null,
    businessAccountName: null,
  };
}

let currentDetail = makeDetail();

beforeEach(() => {
  jest.clearAllMocks();
  mockParams = {};
  currentDetail = makeDetail();
  jest.spyOn(Linking, "openURL").mockImplementation(() => Promise.resolve());
  mockClient.get.mockImplementation((url: string) => {
    if (url === "/api/v1/jobs/categories")
      return Promise.resolve({ items: [CATEGORY] });
    if (url === "/api/v1/business-accounts")
      return Promise.resolve({ items: [] });
    if (url.startsWith("/api/v1/jobs?")) {
      return Promise.resolve(
        url.includes("cursor=next")
          ? {
              items: [makeItem({}, { id: "job-2", title: "Mobile engineer" })],
              nextCursor: null,
            }
          : { items: [makeItem()], nextCursor: "next" },
      );
    }
    if (url === "/api/v1/jobs/job-1") return Promise.resolve(currentDetail);
    if (url.startsWith("/api/v1/me/jobs"))
      return Promise.resolve({ items: [makeItem()], nextCursor: null });
    return Promise.resolve({ items: [], nextCursor: null });
  });
  mockClient.post.mockImplementation((url: string) => {
    if (url === "/api/v1/conversations")
      return Promise.resolve({ id: "conversation-1" });
    return Promise.resolve(currentDetail);
  });
  mockClient.put.mockResolvedValue({});
  mockClient.patch.mockImplementation(() => Promise.resolve(currentDetail));
  mockClient.delete.mockResolvedValue({});
});

function renderScreen(component: React.ReactElement) {
  return render(
    <SafeAreaProvider
      initialMetrics={{
        frame: { x: 0, y: 0, width: 390, height: 844 },
        insets: { top: 0, left: 0, right: 0, bottom: 0 },
      }}
    >
      {/* Real drawer provider + host: Jobs' filters live in its feature
          (right) drawer, opened through the drawer context. */}
      <NavigationDrawerProvider>
        {component}
        <RightDrawerHost />
      </NavigationDrawerProvider>
    </SafeAreaProvider>,
  );
}

describe("Jobs discovery", () => {
  it("interleaves a JOBS_NATIVE sponsored slot and opens its promoted listing", async () => {
    const base = mockClient.get.getMockImplementation()!;
    mockClient.get.mockImplementation((url: string) => {
      if (url.startsWith("/api/v1/ads/serve"))
        return Promise.resolve({
          items: [
            {
              campaignId: "camp-1",
              creativeId: "cr-1",
              placementCode: "JOBS_NATIVE",
              communityId: "community-1",
              format: "NATIVE_CARD",
              advertiserName: "Acme Recruiting",
              headline: "Hiring nurses now",
              primaryText: null,
              description: null,
              callToActionCode: null,
              callToActionLabel: null,
              callToActionUrl: null,
              sourceType: "JOB_LISTING",
              sourceId: "job-9",
              assets: [],
              attributes: null,
            },
          ],
        });
      if (url.startsWith("/api/v1/jobs?"))
        return Promise.resolve({
          items: [1, 2, 3, 4, 5].map((n) =>
            makeItem({}, { id: `job-${n}`, title: `Role ${n}` }),
          ),
          nextCursor: null,
        });
      return base(url);
    });
    mockClient.post.mockResolvedValue({ counted: true, billable: false });

    await renderScreen(<JobsScreen />);
    expect(await screen.findByText("Hiring nurses now")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      "/api/v1/ads/serve?placement=JOBS_NATIVE&limit=2&communityId=community-1",
      { authenticated: true },
    );
    expect(screen.getByText("Role 5")).toBeTruthy();

    await fireEvent.press(screen.getByText("Hiring nurses now"));
    expect(mockRouter.push).toHaveBeenCalledWith("/(app)/jobs/job-9");
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/ads/clicks",
        expect.objectContaining({ campaignId: "camp-1", placementCode: "JOBS_NATIVE" }),
        { authenticated: true },
      ),
    );
  });

  it("renders results, applies debounced search, and loads the next cursor", async () => {
    await renderScreen(<JobsScreen />);
    expect(await screen.findByText("Backend engineer")).toBeTruthy();

    await fireEvent.changeText(
      screen.getByPlaceholderText("Job title, company or keyword"),
      "nurse",
    );
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("search=nurse"),
        { authenticated: true },
      ),
    );

    await fireEvent(screen.getByTestId("jobs-discovery-list"), "onEndReached");
    expect(await screen.findByText("Mobile engineer")).toBeTruthy();
    expect(mockClient.get).toHaveBeenCalledWith(
      expect.stringContaining("cursor=next"),
      { authenticated: true },
    );
  }, 15000);

  it("saves and unsaves a job from the listing card", async () => {
    await renderScreen(<JobsScreen />);
    await fireEvent.press(await screen.findByLabelText("Save job"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/jobs/job-1/save",
        {},
        { authenticated: true },
      ),
    );
    await fireEvent.press(await screen.findByLabelText("Unsave job"));
    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith(
        "/api/v1/jobs/job-1/save",
        { authenticated: true },
      ),
    );
  });

  it("applies the location city filter through the location sheet", async () => {
    await renderScreen(<JobsScreen />);
    await fireEvent.press(screen.getByLabelText("Location: Anywhere"));
    await fireEvent.changeText(
      await screen.findByLabelText("City or region"),
      "Berlin",
    );
    await fireEvent.press(screen.getByLabelText("Apply"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("city=Berlin"),
        { authenticated: true },
      ),
    );
  });

  it("applies category, employment-type chip and sort filters", async () => {
    await renderScreen(<JobsScreen />);
    await fireEvent.press(await screen.findByLabelText("Filters"));
    await fireEvent.press(await screen.findByLabelText("Job category"));
    await fireEvent.press(await screen.findByLabelText("Technology"));
    await fireEvent.press(screen.getByLabelText("Show results"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("categoryId=category-1"),
        { authenticated: true },
      ),
    );

    // The drawer (which also lists "Temporary") unmounts after its exit
    // animation; then only the screen's quick chip remains.
    await waitFor(() => expect(screen.getAllByLabelText("Temporary")).toHaveLength(1));
    await fireEvent.press(screen.getByLabelText("Temporary"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("employmentType=TEMPORARY"),
        { authenticated: true },
      ),
    );

    await fireEvent.press(screen.getByLabelText("Sort jobs"));
    await fireEvent.press(await screen.findByLabelText("Closing soon"));
    await waitFor(() =>
      expect(mockClient.get).toHaveBeenCalledWith(
        expect.stringContaining("sort=CLOSING"),
        { authenticated: true },
      ),
    );
  });

  it("merges the Jobs menu and filters into one right drawer", async () => {
    await renderScreen(<JobsScreen />);
    // The left hamburger is global navigation; the old left filter drawer and
    // right menu button are gone.
    expect(screen.getByLabelText("Open navigation menu")).toBeTruthy();
    expect(screen.queryByLabelText("Jobs menu")).toBeNull();

    await fireEvent.press(await screen.findByLabelText("Filters"));
    expect(await screen.findByLabelText("Show results")).toBeTruthy();
    expect(screen.getByLabelText("Job category")).toBeTruthy();
    await fireEvent.press(screen.getByLabelText("Saved jobs"));
    await waitFor(() =>
      expect(mockRouter.push).toHaveBeenCalledWith("/(app)/jobs/saved"),
    );
    await waitFor(() => expect(screen.queryByLabelText("Show results")).toBeNull());
  });

  it("shows empty and error states", async () => {
    mockClient.get.mockImplementation((url: string) => {
      if (url.startsWith("/api/v1/jobs?"))
        return Promise.resolve({ items: [], nextCursor: null });
      return Promise.resolve({ items: [] });
    });
    const view = await renderScreen(<JobsScreen />);
    expect(await screen.findByText("No jobs found")).toBeTruthy();
    await view.unmount();

    mockClient.get.mockImplementation((url: string) =>
      url.startsWith("/api/v1/jobs?")
        ? Promise.reject(new Error("offline"))
        : Promise.resolve({ items: [] }),
    );
    await renderScreen(<JobsScreen />);
    expect(await screen.findByText("Failed to load jobs.")).toBeTruthy();
    expect(screen.getByText("Retry")).toBeTruthy();
  });
});

describe("Job details", () => {
  beforeEach(() => {
    mockParams = { id: "job-1" };
  });

  it("saves and unsaves a job", async () => {
    await renderScreen(<JobDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("Save job"));
    await waitFor(() =>
      expect(mockClient.put).toHaveBeenCalledWith(
        "/api/v1/jobs/job-1/save",
        {},
        { authenticated: true },
      ),
    );
    await fireEvent.press(await screen.findByLabelText("Unsave job"));
    await waitFor(() =>
      expect(mockClient.delete).toHaveBeenCalledWith(
        "/api/v1/jobs/job-1/save",
        { authenticated: true },
      ),
    );
  });

  it("opens external applications without creating an application row", async () => {
    currentDetail = makeDetail(
      {},
      {
        applicationMethod: "EXTERNAL",
        applicationUrl: "https://example.com/apply",
      },
    );
    await renderScreen(<JobDetailScreen />);
    await fireEvent.press(
      await screen.findByLabelText("Apply on external website"),
    );
    await waitFor(() =>
      expect(Linking.openURL).toHaveBeenCalledWith("https://example.com/apply"),
    );
    expect(mockClient.post).not.toHaveBeenCalledWith(
      "/api/v1/jobs/job-1/applications",
      expect.anything(),
      expect.anything(),
    );
  });

  it("creates a JOB_LISTING conversation through existing messaging", async () => {
    await renderScreen(<JobDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("Contact employer"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/conversations",
        {
          contextType: "JOB_LISTING",
          contextId: "job-1",
          recipientUserId: "owner-1",
        },
        { authenticated: true },
      ),
    );
    expect(mockRouter.push).toHaveBeenCalledWith("/messages/conversation-1");
  });

  it("hides applications while preserving contact on a contact-only job", async () => {
    currentDetail = makeDetail(
      {},
      { applicationsEnabled: false, contactEnabled: true },
    );
    await renderScreen(<JobDetailScreen />);

    expect(await screen.findByText("Backend engineer")).toBeTruthy();
    expect(screen.queryByLabelText("Apply now")).toBeNull();
    expect(screen.getByLabelText("Contact employer")).toBeTruthy();
  });

  it("hides employer contact while preserving applications on an apply-only job", async () => {
    currentDetail = makeDetail(
      {},
      { applicationsEnabled: true, contactEnabled: false },
    );
    await renderScreen(<JobDetailScreen />);

    expect(await screen.findByLabelText("Apply now")).toBeTruthy();
    expect(screen.queryByLabelText("Contact employer")).toBeNull();
  });

  it("exposes owner lifecycle and application management", async () => {
    currentDetail = makeDetail({ canManage: true });
    jest
      .spyOn(Alert, "alert")
      .mockImplementation((_title, _message, buttons) => {
        buttons?.find((button) => button.text === "Close")?.onPress?.();
      });
    await renderScreen(<JobDetailScreen />);
    await fireEvent.press(await screen.findByLabelText("Review applications"));
    expect(mockRouter.push).toHaveBeenCalledWith(
      "/(app)/jobs/applications/job-1",
    );
    await fireEvent.press(screen.getByLabelText("Close listing"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/jobs/job-1/close",
        undefined,
        { authenticated: true },
      ),
    );
  });
});

describe("Job editor and collections", () => {
  it("validates and creates a job through the wizard", async () => {
    await renderScreen(<JobEditorScreen />);

    // Step 1 — Post as & audience (defaults are fine).
    await fireEvent.press(screen.getByLabelText("Continue"));

    // Step 2 — Job details: a missing title blocks advancing.
    await fireEvent.changeText(
      await screen.findByLabelText("Employer name (required)"),
      "Diasporum",
    );
    await fireEvent.press(await screen.findByLabelText("Technology"));
    await fireEvent.press(screen.getByLabelText("Continue"));
    expect(await screen.findByText("Enter a job title.")).toBeTruthy();
    expect(mockClient.post).not.toHaveBeenCalledWith(
      "/api/v1/jobs",
      expect.anything(),
      expect.anything(),
    );

    await fireEvent.changeText(
      screen.getByLabelText("Job title (required)"),
      "Backend engineer",
    );
    await fireEvent.changeText(
      screen.getByLabelText("Description (required)"),
      "Build community services",
    );
    await fireEvent.press(screen.getByLabelText("Continue"));

    // Step 3 — Role & location.
    await fireEvent.changeText(
      await screen.findByLabelText("City"),
      "Frankfurt",
    );
    await fireEvent.press(screen.getByLabelText("Continue"));

    // Continue through pay, then make this a contact-only listing.
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(await screen.findByLabelText("Applicants can apply"));
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(screen.getByLabelText("Publish job"));
    await waitFor(() =>
      expect(mockClient.post).toHaveBeenCalledWith(
        "/api/v1/jobs",
        expect.objectContaining({
          title: "Backend engineer",
          categoryIds: ["category-1"],
          applicationsEnabled: false,
          contactEnabled: true,
          draft: false,
        }),
        { authenticated: true },
      ),
    );
    expect(mockRouter.replace).toHaveBeenCalledWith("/(app)/jobs/job-1");
  });

  it("omits immutable category IDs when editing a published job", async () => {
    mockParams = { id: "job-1" };
    currentDetail = makeDetail({ canManage: true });
    await renderScreen(<JobEditorScreen edit />);
    await fireEvent.press(await screen.findByLabelText("Continue"));
    expect(await screen.findByDisplayValue("Backend engineer")).toBeTruthy();
    await fireEvent.changeText(
      screen.getByLabelText("Job title (required)"),
      "Senior backend engineer",
    );
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(screen.getByLabelText("Continue"));
    await fireEvent.press(screen.getByLabelText("Save changes"));
    await waitFor(() =>
      expect(mockClient.patch).toHaveBeenCalledWith(
        "/api/v1/jobs/job-1",
        expect.objectContaining({ title: "Senior backend engineer" }),
        { authenticated: true },
      ),
    );
    const request = mockClient.patch.mock.calls[0][1] as Record<
      string,
      unknown
    >;
    expect(request).not.toHaveProperty("categoryIds");
  });

  it.each([
    { mode: "my" as const, title: "My job listings" },
    { mode: "saved" as const, title: "Saved jobs" },
  ])("loads $title", async ({ mode, title }) => {
    await renderScreen(<JobCollectionScreen mode={mode} />);
    expect(await screen.findByText(title)).toBeTruthy();
    expect(await screen.findByText("Backend engineer")).toBeTruthy();
  });
});
