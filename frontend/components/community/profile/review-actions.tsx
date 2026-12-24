'use client';

import * as React from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { fetchPostsMe, REPORT_REASONS, type ReportReason } from '@/lib/api/community-posts';
import { removeReviewResponse, reportReview, respondToReview } from '@/lib/api/community-showcase';
import { errorMessage } from '@/lib/api/errors';
import { useAuth } from '@/lib/auth/auth-provider';
import { Button } from '@/components/ui/button';
import { ReportDialog } from '@/components/community/posts/report-dialog';

const MAX = 1000;

/**
 * Reply / report controls under a review — drawn ONLY for the people who may
 * manage this organiser's community. Everybody else gets nothing (the public
 * page stays a server render); the server re-checks every call regardless.
 *
 * An organiser can answer a review or report it to the platform. There is no
 * "remove" here and that is the point: only a moderator can hide a review.
 */
export function ReviewActions({
  organizationId,
  reviewId,
  initialResponse,
}: {
  organizationId: string;
  reviewId: string;
  initialResponse: string | null;
}) {
  const { user } = useAuth();
  const me = useQuery({
    queryKey: ['community-posts-me', organizationId, ''],
    queryFn: () => fetchPostsMe(organizationId, []),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
  const [open, setOpen] = React.useState(false);
  const [text, setText] = React.useState(initialResponse ?? '');
  const [saved, setSaved] = React.useState<string | null>(initialResponse);
  const [reporting, setReporting] = React.useState(false);

  const save = useMutation({
    mutationFn: () => respondToReview(reviewId, text.trim()),
    onSuccess: (r) => {
      setSaved(r.body);
      setOpen(false);
    },
  });
  const remove = useMutation({
    mutationFn: () => removeReviewResponse(reviewId),
    onSuccess: () => {
      setSaved(null);
      setText('');
      setOpen(false);
    },
  });

  if (!me.data?.can_manage) return null;

  return (
    <div className="flex flex-col gap-2 border-t border-border pt-3">
      {saved !== null && !open ? (
        <p className="text-caption text-muted-foreground">
          Your response is live beneath this review.
        </p>
      ) : null}
      {open ? (
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (text.trim()) save.mutate();
          }}
        >
          <label htmlFor={`resp-${reviewId}`} className="text-caption font-semibold">
            Official response
          </label>
          <textarea
            id={`resp-${reviewId}`}
            rows={3}
            maxLength={MAX}
            value={text}
            onChange={(e) => setText(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-body-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          {save.isError ? (
            <p role="alert" className="text-body-sm font-medium text-foreground">
              {errorMessage(save.error)}
            </p>
          ) : null}
          <div className="flex items-center gap-2">
            <span className="text-caption tabular-nums text-muted-foreground">
              {text.length}/{MAX}
            </span>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="ml-auto"
              onClick={() => setOpen(false)}
            >
              Cancel
            </Button>
            <Button type="submit" size="sm" disabled={!text.trim()} loading={save.isPending}>
              {saved === null ? 'Post response' : 'Save response'}
            </Button>
          </div>
        </form>
      ) : (
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="outline" onClick={() => setOpen(true)}>
            {saved === null ? 'Respond' : 'Edit response'}
          </Button>
          {saved !== null ? (
            <Button
              size="sm"
              variant="ghost"
              loading={remove.isPending}
              onClick={() => remove.mutate()}
            >
              Remove response
            </Button>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => setReporting(true)}>
            Report review
          </Button>
        </div>
      )}
      <ReportDialog
        open={reporting}
        onOpenChange={setReporting}
        what="review"
        submit={(reason: ReportReason, description: string) =>
          reportReview(reviewId, reason, description)
        }
      />
    </div>
  );
}

export { REPORT_REASONS };
