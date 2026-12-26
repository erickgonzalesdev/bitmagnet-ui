import { FACET_DEFS, PAGE_SIZE, facetRelevant, type SearchState } from "./search";
import type { SearchResult } from "./types";

export const SEARCH_QUERY = `query TorrentContentSearch($input: TorrentContentSearchQueryInput!) {
  torrentContent {
    search(input: $input) {
      totalCount
      totalCountIsEstimate
      hasNextPage
      items {
        id
        infoHash
        contentType
        title
        seeders
        leechers
        publishedAt
        videoResolution
        videoSource
        videoCodec
        releaseGroup
        languages { id name }
        content {
          title
          releaseYear
          overview
          voteAverage
          metadataSource { key name }
          externalLinks { url }
        }
        torrent {
          name
          size
          seeders
          leechers
          filesCount
          singleFile
          fileType
          sources { key name }
          tagNames
          magnetUri
        }
      }
      aggregations {
        contentType { value label count isEstimate }
        torrentSource { value label count isEstimate }
        torrentTag { value label count isEstimate }
        torrentFileType { value label count isEstimate }
        language { value label count isEstimate }
        genre { value label count isEstimate }
        releaseYear { value label count isEstimate }
        videoResolution { value label count isEstimate }
        videoSource { value label count isEstimate }
      }
    }
  }
}`;

export const FILES_QUERY = `query TorrentFiles($input: TorrentFilesQueryInput!) {
  torrent {
    files(input: $input) {
      totalCount
      items { infoHash index path extension fileType size }
    }
  }
}`;

export const STATUS_QUERY = `query Status {
  version
  health { status checks { key status timestamp error } }
  workers { listAll { workers { key started } } }
}`;

export const QUEUE_QUERY = `query QueueJobs($input: QueueJobsQueryInput!) {
  queue {
    jobs(input: $input) {
      totalCount
      items { id queue status priority retries maxRetries runAfter ranAt error createdAt }
      aggregations {
        queue { value label count }
        status { value label count }
      }
    }
  }
}`;

function graphqlFacets(state: SearchState): Record<string, unknown> {
  const facets: Record<string, unknown> = {
    contentType: state.type
      ? { aggregate: true, filter: [state.type === "null" ? null : state.type] }
      : { aggregate: true },
  };
  for (const def of FACET_DEFS) {
    if (!facetRelevant(def.key, state.type)) continue;
    const filter = state.filters[def.key] ?? [];
    if (!state.open.includes(def.key) && !filter.length) continue;
    facets[def.key] = {
      aggregate: true,
      ...(filter.length ? { filter, logic: "or" } : {}),
    };
  }
  return facets;
}

export function searchInput(state: SearchState): Record<string, unknown> {
  return {
    queryString: state.q || undefined,
    limit: PAGE_SIZE,
    page: state.page,
    totalCount: true,
    hasNextPage: true,
    orderBy: [{ field: state.sort, descending: state.desc }],
    facets: graphqlFacets(state),
  };
}

export function searchFacets(state: SearchState): Record<string, unknown> {
  return graphqlFacets(state);
}

export type { SearchResult };
