export const restrictionsContent = {
  title: "Restrictions",
  description: "What Post Bridge can read and publish through the social platform APIs it uses.",
  lastUpdated: "22 December 2026",
  summary: [
    "Instagram insights are for connected professional accounts, and the metrics you see depend on the post format.",
    "TikTok’s Display API supplies performance data for public videos on your connected account.",
  ],
  availableHeading: "Available",
  unavailableHeading: "Not available",
  platforms: [
    {
      name: "Instagram",
      available: ["Reach", "Views", "Likes", "Comment count", "Saves", "Shares", "Average watch time for Reels"],
      unavailable: [
        {
          label: "Actual completion rate",
          impact:
            "We divide average watch time by Reel length to estimate how much of the video people watched on average, which can’t tell you how many viewers finished.",
        },
        {
          label: "Comment text",
          impact:
            "You can read comment text here once Meta grants Post Bridge Advanced Access and you authorise comment access.",
        },
        {
          label: "Second-by-second retention and first-two-second retention",
          impact:
            "The API leaves out these metrics, so the report can’t show how many viewers stayed for two seconds or when they stopped watching.",
        },
        {
          label: "Collaborator invitations",
          impact:
            "Post Bridge can’t send collaborator invitations, so you’ll need to invite people in the Instagram app.",
        },
      ],
    },
    {
      name: "TikTok",
      available: ["Views", "Likes", "Comment count", "Shares"],
      unavailable: [
        {
          label: "Average watch time, completion rate and retention",
          impact:
            "The Display API leaves out these metrics, so the report can’t show how long people watched, how many finished or when they stopped watching.",
        },
        {
          label: "Comment text",
          impact:
            "The Display API gives us the comment count, so you’ll need to open TikTok to read what people wrote.",
        },
        {
          label: "Public publishing before audit approval",
          impact:
            "Until Post Bridge passes TikTok’s Content Posting API audit, you can save a draft or, where private posting is available, publish a post only you can see.",
        },
      ],
    },
  ],
  plannedHeading: "Planned platforms",
  plannedStatus: "Coming soon",
  plannedPlatforms: ["Facebook", "Threads", "X"],
};
