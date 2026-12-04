import unittest
from unittest.mock import patch

from app.services import learning_sources as sources


PLAYLIST = "PLabcdef0123456789"
VIDEO_A = "abcdefghijk"
VIDEO_B = "mnopqrstuvw"


def playlist_item(position, video_id):
    return {"snippet": {"position": position}, "contentDetails": {"videoId": video_id}}


def video(video_id, duration, *, private=False, embeddable=True):
    return {
        "id": video_id, "snippet": {"title": video_id},
        "contentDetails": {"duration": duration},
        "status": {"privacyStatus": "private" if private else "public", "embeddable": embeddable},
    }


class LearningSourceTests(unittest.TestCase):
    def setUp(self):
        self.enterContext(patch.dict(sources.os.environ, {"YOUTUBE_API_KEY": "synthetic-provider-key"}))

    def test_search_deduplicates_and_does_not_approve_candidates(self):
        result = {"id": {"playlistId": PLAYLIST}, "snippet": {"title": "Example playlist"}}
        with patch.object(sources, "_youtube_items", return_value={"items": [result, result]}) as api:
            candidates = sources.search_youtube_playlists("Data analytics")
            self.assertEqual(len(candidates), 1)
            self.assertEqual(candidates[0]["verification_status"], "unverified")
            self.assertEqual(candidates[0]["publication_status"], "draft")
            self.assertEqual(api.call_args.kwargs["safeSearch"], "strict")

    def test_playlist_loads_every_lesson_in_publisher_order(self):
        playlist = {"id": PLAYLIST, "snippet": {"title": "Example", "channelTitle": "Example University"},
                    "contentDetails": {"itemCount": 2}, "status": {"privacyStatus": "public"}}
        responses = [
            {"items": [playlist]},
            {"items": [playlist_item(1, VIDEO_B)], "nextPageToken": "next"},
            {"items": [playlist_item(0, VIDEO_A)]},
            {"items": [video(VIDEO_B, "PT2M", embeddable=False), video(VIDEO_A, "PT3M30S")]},
        ]
        with patch.object(sources, "_youtube_items", side_effect=responses):
            result = sources.fetch_youtube_playlist(PLAYLIST)
        self.assertEqual([lesson["video_id"] for lesson in result["lessons"]], [VIDEO_A, VIDEO_B])
        self.assertEqual([lesson["embeddable"] for lesson in result["lessons"]], [True, False])
        self.assertEqual([lesson["duration_minutes"] for lesson in result["lessons"]], [4, 2])
        self.assertEqual(result["publication_status"], "draft")

    def test_inaccessible_lesson_prevents_partial_import(self):
        playlist = {"id": PLAYLIST, "snippet": {"title": "Example"}, "contentDetails": {"itemCount": 1},
                    "status": {"privacyStatus": "public"}}
        responses = [{"items": [playlist]}, {"items": [playlist_item(0, VIDEO_A)]},
                     {"items": [video(VIDEO_A, "PT1M", private=True)]}]
        with patch.object(sources, "_youtube_items", side_effect=responses):
            with self.assertRaises(sources.LearningSourceError) as caught:
                sources.fetch_youtube_playlist(PLAYLIST)
        self.assertEqual(caught.exception.status, "incomplete")

    def test_curated_catalog_has_unique_ids_and_complete_publisher_sequence(self):
        catalog = sources.curated_courses()
        self.assertEqual(len({item["id"] for item in catalog}), len(catalog))
        self.assertEqual(len({item["source_url"] for item in catalog}), len(catalog))
        playlist = next(item for item in catalog if item["id"] == "harvard-cs50p-lecture-playlist")
        self.assertEqual([lesson["id"] for lesson in playlist["lessons"]], [f"lecture-{i}" for i in range(10)])
