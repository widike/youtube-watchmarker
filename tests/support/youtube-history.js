export const video = (id, title = "History video") => ({
  videoRenderer: { videoId: id, title: { simpleText: title } },
});
export const continuation = (token) => ({
  continuationItemRenderer: {
    continuationEndpoint: { continuationCommand: { token } },
  },
});
export function page(items, tabIndex = 0) {
  const tabs = Array.from({ length: tabIndex }, () => ({ tabRenderer: {} }));
  tabs.push({
    tabRenderer: {
      selected: true,
      content: {
        sectionListRenderer: { contents: [section(items)] },
      },
    },
  });
  return `<script>ytcfg.set(${JSON.stringify({
    INNERTUBE_API_KEY: "test-key",
    INNERTUBE_CONTEXT: { client: { clientName: "WEB", clientVersion: "1" } },
    INNERTUBE_CONTEXT_CLIENT_NAME: 1,
    SESSION_INDEX: "2",
  })});var ytInitialData = ${JSON.stringify({
    contents: {
      twoColumnBrowseResultsRenderer: { tabs },
    },
  })};</script>`;
}
export const section = (items, day = "Today") => ({
  itemSectionRenderer: {
    header: { itemSectionHeaderRenderer: { title: { simpleText: day } } },
    contents: items,
  },
});
export const response = (items) => ({
  onResponseReceivedActions: [
    {
      appendContinuationItemsAction: { continuationItems: [section(items)] },
    },
  ],
});
