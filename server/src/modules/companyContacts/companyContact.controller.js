import { StatusCodes } from "http-status-codes";
import { companyContactService } from "./companyContact.service.js";

const getReqMeta = (req) => ({
  ip: req.ip || "",
  userAgent: req.get("user-agent") || "",
});

export const getCompanyContactMeta = async (_req, res) => {
  res.status(StatusCodes.OK).json(companyContactService.getContactMeta());
};

export const createCompanyContact = async (req, res) => {
  const data = await companyContactService.createContact(
    req.user,
    req.params.companyId,
    req.body,
    getReqMeta(req),
  );
  res.status(StatusCodes.CREATED).json({ msg: "Company contact created", ...data });
};

export const listCompanyContacts = async (req, res) => {
  const data = await companyContactService.listContactsForCompany(
    req.user,
    req.params.companyId,
    req.query,
  );
  res.status(StatusCodes.OK).json(data);
};

export const getCompanyContactById = async (req, res) => {
  const data = await companyContactService.getContactById(req.user, req.params.contactId);
  res.status(StatusCodes.OK).json(data);
};

export const updateCompanyContact = async (req, res) => {
  const data = await companyContactService.updateContact(
    req.user,
    req.params.contactId,
    req.body,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Company contact updated", ...data });
};

export const updateCompanyContactStatus = async (req, res) => {
  const data = await companyContactService.changeContactStatus(
    req.user,
    req.params.contactId,
    req.body.status,
    { replacementPrimaryContactId: req.body.replacement_primary_contact_id || null },
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Company contact status updated", ...data });
};

export const setPrimaryCompanyContact = async (req, res) => {
  const data = await companyContactService.setPrimaryContact(
    req.user,
    req.params.contactId,
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Primary company contact updated", ...data });
};

export const archiveCompanyContact = async (req, res) => {
  const data = await companyContactService.archiveContact(
    req.user,
    req.params.contactId,
    req.body || {},
    getReqMeta(req),
  );
  res.status(StatusCodes.OK).json({ msg: "Company contact archived", ...data });
};
